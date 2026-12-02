# NBA Wins League (web app)

Static site: no build step. Deploy this folder as-is.

Cloudflare Pages: Workers & Pages > Create > Pages > Upload assets > drop this folder (or the zip).
Build command: none. Output directory: this folder.

After the first deploy, in Supabase (Authentication):
1. URL Configuration: set Site URL to your Pages address (https://YOUR-PROJECT.pages.dev) and add it under Redirect URLs.
2. Email Templates > Magic Link: add the code so Home Screen users can type it:
   <p>Your sign-in code: <b>{{ .Token }}</b></p>
   (keep the existing {{ .ConfirmationURL }} link)
3. (Optional) Add an SMTP provider. Supabase's built-in email sender is limited to a few emails per hour.
