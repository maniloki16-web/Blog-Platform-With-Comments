const authForm = document.getElementById('auth-form');
const logoutButton = document.getElementById('logout-button');
const createPostBox = document.getElementById('create-post-box');
const postForm = document.getElementById('post-form');
const postsContainer = document.getElementById('posts');
const postTemplate = document.getElementById('post-template');

let currentUser = null;

async function request(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    ...options
  });
  return res.json();
}

function setAuthState(user) {
  currentUser = user;
  if (user) {
    logoutButton.classList.remove('hidden');
    createPostBox.classList.remove('hidden');
  } else {
    logoutButton.classList.add('hidden');
    createPostBox.classList.add('hidden');
  }
}

function renderPosts(posts) {
  postsContainer.innerHTML = '';
  posts.forEach((post) => {
    const card = postTemplate.content.cloneNode(true);
    card.querySelector('.post-title').textContent = post.title;
    card.querySelector('.post-body').textContent = post.content;
    card.querySelector('.post-meta').textContent = `By ${post.username} • ${new Date(post.created_at).toLocaleString()}`;

    const commentSection = card.querySelector('.comments-section');
    const commentsList = card.querySelector('.comments-list');
    const commentForm = card.querySelector('.comment-form');
    const commentInput = card.querySelector('.comment-input');
    const actions = card.querySelector('.post-actions');

    const showCommentsButton = document.createElement('button');
    showCommentsButton.textContent = 'Show Comments';
    showCommentsButton.addEventListener('click', async () => {
      const data = await request(`/api/posts/${post.id}`);
      commentsList.innerHTML = '';
      data.comments.forEach((comment) => {
        const commentEl = document.createElement('div');
        commentEl.className = 'comment-item';
        commentEl.textContent = `${comment.username}: ${comment.comment}`;
        commentsList.appendChild(commentEl);
      });
      commentSection.classList.toggle('hidden');
    });
    actions.appendChild(showCommentsButton);

    if (currentUser && currentUser.id === post.user_id) {
      const editButton = document.createElement('button');
      editButton.textContent = 'Edit';
      editButton.addEventListener('click', () => {
        const title = prompt('New title', post.title);
        const content = prompt('New content', post.content);
        if (title && content) {
          request(`/api/posts/${post.id}`, {
            method: 'PUT',
            body: JSON.stringify({ title, content })
          }).then(() => loadPosts());
        }
      });
      actions.appendChild(editButton);

      const deleteButton = document.createElement('button');
      deleteButton.textContent = 'Delete';
      deleteButton.addEventListener('click', () => {
        if (confirm('Delete this post?')) {
          request(`/api/posts/${post.id}`, { method: 'DELETE' }).then(() => loadPosts());
        }
      });
      actions.appendChild(deleteButton);
    }

    commentForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!currentUser) {
        alert('Log in first');
        return;
      }
      await request(`/api/posts/${post.id}/comments`, {
        method: 'POST',
        body: JSON.stringify({ comment: commentInput.value })
      });
      commentInput.value = '';
      showCommentsButton.click();
    });

    postsContainer.appendChild(card);
  });
}

async function loadUser() {
  const data = await request('/api/user');
  if (!data.error) {
    setAuthState(data);
  }
}

async function loadPosts() {
  const posts = await request('/api/posts');
  if (!posts.error) {
    renderPosts(posts);
  }
}

authForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const username = document.getElementById('username').value.trim();
  const password = document.getElementById('password').value.trim();
  const authResult = await request('/api/login', {
    method: 'POST',
    body: JSON.stringify({ username, password })
  });
  if (authResult.error) {
    const registerResult = await request('/api/register', {
      method: 'POST',
      body: JSON.stringify({ username, password })
    });
    if (registerResult.error) {
      alert(registerResult.error);
      return;
    }
    setAuthState(registerResult);
  } else {
    setAuthState(authResult);
  }
});

logoutButton.addEventListener('click', async () => {
  await request('/api/logout', { method: 'POST' });
  setAuthState(null);
});

postForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const title = document.getElementById('post-title').value.trim();
  const content = document.getElementById('post-content').value.trim();
  if (!title || !content) {
    return;
  }
  await request('/api/posts', {
    method: 'POST',
    body: JSON.stringify({ title, content })
  });
  postForm.reset();
  loadPosts();
});

loadUser().finally(loadPosts);
