---
title: One-time links and generic answers need checks the auth library does not make
date: 2027-01-01
category: security-issues
module: auth service
problem_type: security_issue
component: authentication
tags: [better-auth, password-reset, enumeration, one-time-secrets, data-export]
---

# One-time links and generic answers

## What to check
| Area | Check |
|---|---|
| One-time link | Ask for two, use one, then try the other. Repeat with the same change made while signed in |
| Same answer for known and unknown | Compare the two bodies **field by field**, values included, not only the status and the message |
| Text after a generic answer | The main text must not claim an email was sent when the server will not say so; check the toast, the page and the resend button |
| Failure sent back in a URL | Open the broken link signed out **and** signed in: the redirect may drop the error, or show the success message |
| Secrets shown once | Close with Escape, the close icon and the back button before confirming they were saved |
| Copy of my data | Compare it with what deleting the account removes, and with what the privacy page promises |

## Why
The library consumes only the link that was used, and fills its stand-in user without the defaults that plugins
add. Both look right in a happy-path test.

## Where the rules live
- `auth/src/password-reset-safety.ts`: every password change drops the other reset links.
- `auth/src/synthetic-user.ts`: must follow the plugins. When a plugin adds a user field, its test fails until the
  stand-in has it too.

## Seeds and migrations
A migration that forbids a state also needs the demo seed checked: run every migration on an empty database, then
the seed, and count the accounts.
