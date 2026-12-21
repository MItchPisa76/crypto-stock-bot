import { test } from 'node:test';
import assert from 'node:assert/strict';
import { esc, signInHtml, registerHtml, cookiesHtml, PUBLIC_PATH, COOKIES_PATH } from '../pages.js';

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

test('Public access is a form on the sign-in page only when on; every page links the cookie policy', () => {
  const off = signInHtml({ signIn: '/in', register: '/in?register=1' });
  assert.doesNotMatch(off, /Public access/);
  const on = signInHtml({ signIn: '/in', register: '/in?register=1', publicAccess: true });
  assert.match(on, new RegExp(`<form method="post" action="${PUBLIC_PATH}"><input type="hidden" name="back" value="/"><button[^>]*>Public access \\(paper only\\)`));
  // the page the visitor asked for rides along, as text
  const back = signInHtml({ signIn: '/in', register: '/in?register=1', publicAccess: true, back: '/x?a=1&b="2"' });
  assert.match(back, /<input type="hidden" name="back" value="\/x\?a=1&#38;b=&#34;2&#34;">/);
  for (const page of [off, on, registerHtml({ email: 'a@x.com', back: '/', signOut: '/out' })]) assert.match(page, new RegExp(`href="${COOKIES_PATH}">Cookie policy`));
});

test('cookiesHtml: the sign-in cookies always; the public cookie, storage line and idle time only with public access', () => {
  const off = cookiesHtml();
  assert.match(off, /bot_session/);
  assert.match(off, /bot_signin/);
  assert.doesNotMatch(off, /bot_guest|Public access/);
  const on = cookiesHtml({ publicAccess: true, idleMinutes: 20 });
  assert.match(on, /bot_guest/);
  assert.match(on, /about 20 minutes/);
  assert.match(on, /with public access, your assets, strategies/);
});
