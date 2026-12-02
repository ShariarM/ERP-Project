import { signInWithEmailAndPassword, signOut, sendPasswordResetEmail } from 'firebase/auth';
import { auth, authMessage } from './firebase.js';
import { me, authReady } from './api.js';
import { saveSession, clearSession } from './session.js';
import { homeFor } from './roles.js';

// Already signed in (Firebase remembers you)? Skip the form and go straight to your page.
authReady.then(async (firebaseUser) => {
  if (!firebaseUser) return;
  try {
    const user = await me();
    saveSession(user);
    window.location.href = homeFor(user.role);
  } catch { /* not usable: show the normal login form */ }
});

const form    = document.getElementById('loginForm');
const errorEl = document.getElementById('error');
const infoEl  = document.getElementById('info');

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  errorEl.classList.add('hidden');
  infoEl.classList.add('hidden');

  const email    = document.getElementById('email').value.trim();
  const password = document.getElementById('password').value;

  try {
    // 1. Firebase checks the email + password
    await signInWithEmailAndPassword(auth, email, password);

    // 2. Our server tells us the person's role (stored in MySQL)
    let user;
    try {
      user = await me();
    } catch (err) {
      await signOut(auth).catch(() => {});
      clearSession();
      throw new Error(err.code === 'NO_PROFILE'
        ? 'Your password is correct, but this account has no department in the system. ' +
          'If you are the admin, make sure ADMIN_EMAIL in .env is exactly this email, then restart the server. ' +
          'Otherwise ask the admin to delete this account in Firebase so you can sign up again.'
        : err.message);
    }

    saveSession(user);
    window.location.href = homeFor(user.role);
  } catch (err) {
    errorEl.textContent = err.code ? authMessage(err) : (err.message || 'Login failed');
    errorEl.classList.remove('hidden');
  }
});

// "Forgot password?": Firebase emails a reset link (works on any hosting, no mail server needed)
document.getElementById('forgotBtn').addEventListener('click', async () => {
  errorEl.classList.add('hidden');
  infoEl.classList.add('hidden');
  const email = document.getElementById('email').value.trim();
  if (!email) {
    errorEl.textContent = 'Type your email in the box above first, then click "Forgot password?".';
    errorEl.classList.remove('hidden');
    return;
  }
  try {
    await sendPasswordResetEmail(auth, email);
    infoEl.textContent = `If an account exists for ${email}, a password reset link has been sent. Check your inbox and spam folder.`;
    infoEl.classList.remove('hidden');
  } catch (err) {
    errorEl.textContent = authMessage(err);
    errorEl.classList.remove('hidden');
  }
});
