'use strict';

const fs     = require('fs');
const path   = require('path');
const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');

const USERS_PATH = path.join(__dirname, '..', 'data', 'users.json');

// Allowed username characters
const USERNAME_RE = /^[a-zA-Z0-9_-]{3,32}$/;

function readUsers() {
  try {
    return JSON.parse(fs.readFileSync(USERS_PATH, 'utf8'));
  } catch {
    return [];
  }
}

function writeUsers(users) {
  fs.writeFileSync(USERS_PATH, JSON.stringify(users, null, 2), 'utf8');
}

function findByUsername(username) {
  return readUsers().find(u => u.username.toLowerCase() === username.toLowerCase()) || null;
}

function findById(id) {
  return readUsers().find(u => u.id === id) || null;
}

async function register(username, password) {
  if (!USERNAME_RE.test(username)) {
    throw new Error('Username must be 3-32 characters: letters, numbers, _ or -');
  }
  if (typeof password !== 'string' || password.length < 6 || password.length > 128) {
    throw new Error('Password must be 6-128 characters.');
  }
  if (findByUsername(username)) {
    throw new Error('Username already taken.');
  }
  const hash = await bcrypt.hash(password, 12);
  const user = {
    id:           uuidv4(),
    username,
    passwordHash: hash,
    createdAt:    new Date().toISOString()
  };
  const users = readUsers();
  users.push(user);
  writeUsers(users);
  return { id: user.id, username: user.username };
}

async function login(username, password) {
  const user = findByUsername(username);
  // Always compare to prevent timing-based user enumeration
  const dummyHash = '$2a$12$invalidhashpaddingtomatchcostfactor000000000000000000000';
  const hash = user ? user.passwordHash : dummyHash;
  const ok = await bcrypt.compare(password, hash);
  if (!user || !ok) {
    throw new Error('Invalid username or password.');
  }
  return { id: user.id, username: user.username };
}

async function updatePassword(userId, currentPassword, newPassword) {
  if (typeof newPassword !== 'string' || newPassword.length < 6 || newPassword.length > 128) {
    throw new Error('New password must be 6-128 characters.');
  }
  const users = readUsers();
  const idx = users.findIndex(u => u.id === userId);
  if (idx === -1) throw new Error('User not found.');
  const ok = await bcrypt.compare(currentPassword, users[idx].passwordHash);
  if (!ok) throw new Error('Current password is incorrect.');
  users[idx].passwordHash = await bcrypt.hash(newPassword, 12);
  writeUsers(users);
}

module.exports = { register, login, findById, findByUsername, updatePassword };
