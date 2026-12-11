# Setting up Google sign-in (one time, site owner only)

Players and other DMs don't do any of this. They just click **Sign in with Google**. Each person's campaigns go
into a "Battlegrounds" folder in **their own** Google Drive, and the site can only see the files it made there.

It takes about 10–15 minutes and is free. Google renames menus from time to time; if a name below doesn't match,
look for the closest one.

## 1. Create a project

1. Go to https://console.cloud.google.com/ and sign in with your Google account.
2. At the top, open the project picker → **New project**. Name it `Battlegrounds` → **Create**, then select it.

## 2. Turn on the Google Drive API

1. Menu → **APIs & Services** → **Library**.
2. Search for **Google Drive API** → open it → **Enable**.

## 3. Set up the sign-in screen (Google Auth Platform)

1. Menu → **APIs & Services** → **OAuth consent screen** (it may open **Google Auth Platform** → **Get started**).
2. **App information**: app name `Battlegrounds`, your email as the support email.
3. **Audience**: **External**.
4. **Contact information**: your email. Accept the policy → **Create**.
5. **Audience** page: the publishing status should be **Testing**. Under **Test users** → **Add users**, add your own
   Gmail address and the address of everyone you want to allow (up to 100). Only these accounts can sign in.
6. **Data access** (or "Scopes"): **Add or remove scopes**, tick:
   - `.../auth/userinfo.email`, `.../auth/userinfo.profile`, `openid`
   - `.../auth/drive.file` ("See, edit, create and delete only the specific Google Drive files you use with this app")

   → **Update** → **Save**.

## 4. Create the client ID

1. **Clients** (or **APIs & Services** → **Credentials** → **Create credentials** → **OAuth client ID**).
2. Application type: **Web application**. Name: `Battlegrounds website`.
3. **Authorised JavaScript origins** → add both:
   - `https://omershaul8.github.io`
   - `http://localhost:5173`
4. Leave **Authorised redirect URIs** empty → **Create**.
5. Copy the **Client ID** (it looks like `1234567890-abc123.apps.googleusercontent.com`). You don't need the client
   secret.

## 5. Put the client ID in the site

Send the client ID to Claude, or put it in `src/config.ts`:

```ts
export const GOOGLE_CLIENT_ID = '1234567890-abc123.apps.googleusercontent.com';
```

The client ID is not a secret (every visitor's browser receives it), so it is fine in the public repository.
After the next push, **Sign in with Google** works on https://omershaul8.github.io/battlegrounds/.

## Adding or removing people later

Google Cloud → **Google Auth Platform** → **Audience** → **Test users**. Removing someone stops their next sign-in;
their campaigns stay in their own Drive.

## What people see while the app is in Testing

- A screen "Google hasn't verified this app". They click **Continue** (it's your app; Google just hasn't reviewed it).
- A permission screen listing "See, edit, create and delete only the specific Google Drive files you use with this
  app". It must stay ticked, or the site can't save.
- Sign-in lasts about an hour at a time. After that the top bar shows **Reconnect**: one click, usually no questions.
  Changes made meanwhile are kept in the browser and sent after reconnecting.

## Later: letting anyone sign in (optional)

**Audience** → **Publish app**. Then there's no test-user list, so anyone with a Google account can use it. Google asks
for a home page and a privacy policy link; because the app only uses `drive.file` and basic profile scopes, a full
security review isn't normally needed. No code changes are needed either way.

## If something goes wrong

- **"Access blocked: … has not completed the Google verification process"**: that account isn't a test user (step 3.5).
- **"redirect_uri_mismatch" / "origin not allowed"**: the site address isn't in the Authorised JavaScript origins
  (step 4.3). It must match exactly, with no path and no trailing slash.
- **"The browser blocked the Google pop-up"**: allow pop-ups for the site.
- Inside the Claude artifact preview, sign-in can't work (it's a different web address); use the website.
