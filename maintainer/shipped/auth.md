# Auth

- Client tokens are stored as SHA-256 hashes with a short prefix; plaintext is
  shown once on `token add`/`rotate`. `token migrate` hashes legacy records.
- Expiry is enforced with the same generic 401 for unknown, expired, or
  disabled tokens.
- Dashboard: hashed admin token, login form, HttpOnly SameSite=Strict session
  cookie, CSRF header/form check, global login backoff, `?token=` convenience
  that redirects the secret out of the URL.
- Verified end to end: no token 401, valid token passes, expired token 401,
  anonymous dashboard 302 to login, bad login 401, good login 302 + cookie,
  CSRF-protected logout.
