import { test } from 'node:test';
import assert from 'node:assert/strict';
import { esc, signInHtml, registerHtml } from '../pages.js';

test('esc: outside text never becomes HTML', () => {
  assert.equal(esc('<a href="x">\'&'), '&#60;a href=&#34;x&#34;&#62;&#39;&#38;');
});

test('the sign-in page has both buttons; the register page a form, the email shown as text', () => {
  const signIn = signInHtml({ signIn: '/in', register: '/in?register=1' });
  assert.match(signIn, /href="\/in">Sign in with Google/);
  assert.match(signIn, /Register a new account/);
  const reg = registerHtml({ email: '<b>x@y.com', back: '/"><script>', signOut: '/out' });
  assert.match(reg, /&#60;b&#62;x@y\.com/);
  assert.match(reg, /value="\/&#34;&#62;&#60;script&#62;"/);
  assert.doesNotMatch(reg, /<script>/);
});
