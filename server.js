const express = require('express');
const path = require('path');
const session = require('express-session');
const bcrypt = require('bcrypt');
const sqlite3 = require('sqlite3').verbose();

const app = express();
const db = new sqlite3.Database(path.join(__dirname, 'data.db'));

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(
  session({
    secret: 'blog-platform-secret',
    resave: false,
    saveUninitialized: false,
    cookie: { maxAge: 1000 * 60 * 60 * 24 }
  })
);
app.use(express.static(path.join(__dirname, 'public')));

function initDb() {
  db.serialize(() => {
    db.run(
      `CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT UNIQUE NOT NULL,
        password TEXT NOT NULL
      )`
    );

    db.run(
      `CREATE TABLE IF NOT EXISTS posts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY(user_id) REFERENCES users(id)
      )`
    );

    db.run(
      `CREATE TABLE IF NOT EXISTS comments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        post_id INTEGER NOT NULL,
        user_id INTEGER NOT NULL,
        comment TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY(post_id) REFERENCES posts(id),
        FOREIGN KEY(user_id) REFERENCES users(id)
      )`
    );
  });
}

function requireAuth(req, res, next) {
  if (!req.session.user) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  next();
}

app.post('/api/register', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password are required' });
  }

  try {
    const hash = await bcrypt.hash(password, 10);
    db.run(
      `INSERT INTO users (username, password) VALUES (?, ?)`,
      [username, hash],
      function (err) {
        if (err) {
          return res.status(400).json({ error: 'Username already exists' });
        }
        req.session.user = { id: this.lastID, username };
        res.json({ id: this.lastID, username });
      }
    );
  } catch (error) {
    res.status(500).json({ error: 'Registration failed' });
  }
});

app.post('/api/login', (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password are required' });
  }

  db.get(
    `SELECT id, username, password FROM users WHERE username = ?`,
    [username],
    async (err, user) => {
      if (err || !user) {
        return res.status(401).json({ error: 'Invalid username or password' });
      }

      const match = await bcrypt.compare(password, user.password);
      if (!match) {
        return res.status(401).json({ error: 'Invalid username or password' });
      }

      req.session.user = { id: user.id, username: user.username };
      res.json({ id: user.id, username: user.username });
    }
  );
});

app.post('/api/logout', (req, res) => {
  req.session.destroy(() => {
    res.json({ success: true });
  });
});

app.get('/api/user', (req, res) => {
  if (!req.session.user) {
    return res.status(401).json({ error: 'Not logged in' });
  }
  res.json(req.session.user);
});

app.get('/api/posts', (req, res) => {
  db.all(
    `SELECT posts.*, users.username FROM posts JOIN users ON posts.user_id = users.id ORDER BY created_at DESC`,
    [],
    (err, rows) => {
      if (err) {
        return res.status(500).json({ error: 'Could not fetch posts' });
      }
      res.json(rows);
    }
  );
});

app.get('/api/posts/:id', (req, res) => {
  const postId = req.params.id;
  db.get(
    `SELECT posts.*, users.username FROM posts JOIN users ON posts.user_id = users.id WHERE posts.id = ?`,
    [postId],
    (err, post) => {
      if (err || !post) {
        return res.status(404).json({ error: 'Post not found' });
      }
      db.all(
        `SELECT comments.*, users.username FROM comments JOIN users ON comments.user_id = users.id WHERE comments.post_id = ? ORDER BY created_at ASC`,
        [postId],
        (err2, comments) => {
          if (err2) {
            return res.status(500).json({ error: 'Could not load comments' });
          }
          res.json({ ...post, comments });
        }
      );
    }
  );
});

app.post('/api/posts', requireAuth, (req, res) => {
  const { title, content } = req.body;
  if (!title || !content) {
    return res.status(400).json({ error: 'Title and content are required' });
  }

  db.run(
    `INSERT INTO posts (user_id, title, content) VALUES (?, ?, ?)`,
    [req.session.user.id, title, content],
    function (err) {
      if (err) {
        return res.status(500).json({ error: 'Could not create post' });
      }
      res.json({ id: this.lastID, title, content, user_id: req.session.user.id });
    }
  );
});

app.put('/api/posts/:id', requireAuth, (req, res) => {
  const postId = req.params.id;
  const { title, content } = req.body;
  db.get(`SELECT user_id FROM posts WHERE id = ?`, [postId], (err, post) => {
    if (err || !post) {
      return res.status(404).json({ error: 'Post not found' });
    }
    if (post.user_id !== req.session.user.id) {
      return res.status(403).json({ error: 'Not authorized' });
    }
    db.run(
      `UPDATE posts SET title = ?, content = ? WHERE id = ?`,
      [title, content, postId],
      (updateErr) => {
        if (updateErr) {
          return res.status(500).json({ error: 'Could not update post' });
        }
        res.json({ success: true });
      }
    );
  });
});

app.delete('/api/posts/:id', requireAuth, (req, res) => {
  const postId = req.params.id;
  db.get(`SELECT user_id FROM posts WHERE id = ?`, [postId], (err, post) => {
    if (err || !post) {
      return res.status(404).json({ error: 'Post not found' });
    }
    if (post.user_id !== req.session.user.id) {
      return res.status(403).json({ error: 'Not authorized' });
    }
    db.run(`DELETE FROM comments WHERE post_id = ?`, [postId], (commentErr) => {
      if (commentErr) {
        return res.status(500).json({ error: 'Could not delete comments' });
      }
      db.run(`DELETE FROM posts WHERE id = ?`, [postId], (deleteErr) => {
        if (deleteErr) {
          return res.status(500).json({ error: 'Could not delete post' });
        }
        res.json({ success: true });
      });
    });
  });
});

app.post('/api/posts/:id/comments', requireAuth, (req, res) => {
  const postId = req.params.id;
  const { comment } = req.body;
  if (!comment) {
    return res.status(400).json({ error: 'Comment cannot be empty' });
  }

  db.get(`SELECT id FROM posts WHERE id = ?`, [postId], (err, post) => {
    if (err || !post) {
      return res.status(404).json({ error: 'Post not found' });
    }
    db.run(
      `INSERT INTO comments (post_id, user_id, comment) VALUES (?, ?, ?)`,
      [postId, req.session.user.id, comment],
      function (commentErr) {
        if (commentErr) {
          return res.status(500).json({ error: 'Could not save comment' });
        }
        res.json({ id: this.lastID, post_id: Number(postId), user_id: req.session.user.id, comment });
      }
    );
  });
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

initDb();

const port = process.env.PORT || 3000;
app.listen(port, () => {
  console.log(`Blog platform running on http://localhost:${port}`);
});
