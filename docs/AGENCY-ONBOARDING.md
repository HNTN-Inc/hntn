# Agency onboarding

How an agency runs its clients on Sigmere, written from Hinton Ad's setup. Hinton Ad is customer #1 and goes through exactly these steps, the same as any other agency. The API reference is in [API.md](API.md).

Four steps: **connect → install the tag → prove accuracy → first report.**

## 0. Before you start

- A Sigmere account (email link sign-in, no passwords).
- For each client: their website address, and someone who can add one line to the site's header (you, their developer, or Sigmere's install guide for Squarespace, Wix, WordPress and the rest).
- For accuracy: one source of real leads per client. Any of these works:
  - a CRM (GoHighLevel)
  - the lead inbox, which receives a copy of each form email
  - the owner's one-tap weekly count

## 1. Connect

### Make the agency workspace

Go to **app.sigmere.com/agency** and choose **Create agency workspace**. Your team members join the agency. They see every client; each client sees only its own data.

### Add clients

From **All clients** there are two ways:

- **Add a client:** business name and website. Sigmere makes the client's workspace and site under your agency.
- **Bring in a business you already run:** for a workspace you set up before you had an agency, like Hinton Ad's Neurologik and Annie's Place. Only that business's owner can move it in, and they can take it back any time (Settings → Agency → Leave).

From your own software, an agency API key with `write:clients` does the same: `POST /api/v1/clients`.

### Connect your tools

In **Developers** (link at the top of All clients):

- **API key.** One key, made on the agency, covers every client. Hinton Ad's is called "Hinton HQ". It's shown once, so put it straight into your server's secrets.
- **Webhook.** Point it at your app to hear `lead.created`, `lead.outcome`, `accuracy.changed` and `tag.silent` for every client. Press **Send test** to check your endpoint, and check signatures as shown in API.md.
- **Connect app.** Only needed for businesses that aren't your clients in Sigmere but want to share their data with you. They approve it on `app.sigmere.com/connect`.

### Your brand (optional)

**White-label:** your agency name, product names, logo and colour. Hinton Ad's are "Hinton Tag" and "Hinton AI". It stays off until you tick **Show my brand to my clients**. A custom tag domain (like `tag.hintonad.com`) is saved but not used until Sigmere has checked that it serves the Sigmere tag. For Hinton Ad that switch is a separate, approved step, because `tag.hintonad.com` serves the old Hinton tag on live client sites today.

## 2. Install the tag

Each client's site has one line:

```html
<script async src="https://tag.sigmere.com/s/{siteKey}.js"></script>
```

It's on the client's **Install** page and in `GET /api/v1/sites` (`tag.snippet`). The install page shows **Tag live** within seconds of the first visit. All clients shows each client's tag status, and `tag.silent` fires if a site goes quiet for 24 hours.

Check it end to end: open the site with `?sg_test=1` in a normal browser and send its contact form. It shows as a test lead, kept out of every count. Sigmere ignores headless and automated browsers as bots, so test by hand.

## 3. Prove accuracy

A client shows **Accurate ✓** only when Sigmere's lead count has matched ground truth for 14 days. It must capture at least 95% of real leads, with at least 5 real leads in the window. Until then it says **Checking**, with the percentage captured so far. Conversion uploads to Google Ads, and later AI actions, stay off until a client is accurate.

Give each client one source of ground truth (Connections on the client's site):

| The client uses | Do this |
|---|---|
| GoHighLevel | Connect it with the location id and a Private Integration token (read-only). |
| Form emails only (Squarespace, Wix, Jane App, a plugin…) | **Create my lead inbox address** and add it as a BCC or extra recipient on the form's notification email. |
| Nothing | Turn on the owner's weekly one-tap count (lowest trust). |

For Hinton Ad:

- **hntn.ca:** the lead inbox is on the contact form's BCC. The test lead matched end to end on Dec 4, 2026.
- **Neurologik:** books through Jane App and isn't in GoHighLevel. It uses the lead inbox, added to each Squarespace form's notification list. It stays Checking until its site moves from the old Hinton tag to the Sigmere tag.
- **Annie's Place:** GoHighLevel sub-account "Annie's Place".

Every lead Sigmere missed is listed on Tracking → Accuracy with its likely cause. Read it from `GET /sites/{id}/scorecard` or the `accuracy.changed` webhook.

## 4. First report

Until the reports phase ships the weekly email and the monthly PDF, the first report comes from the API:

- `GET /sites/{id}/sources?from=…&to=…`: visits, leads, booked and won by channel, with ad spend.
- `GET /sites/{id}/leads`: each lead with its source, and `sg_vid` to join it to your CRM.
- `GET /sites/{id}/scorecard`: how far to trust those numbers.

Send outcomes back with `POST /api/v1/outcomes`, using `sg_vid` from the CRM's hidden field, so booked and won jobs count. If the client approved results going to Google Ads, those outcomes are uploaded too.

In the app, each client's Overview, Leads and Sources pages show the same numbers. Every number is labelled with its accuracy state.

## Checklist per client

- [ ] Client added (or brought in) under the agency
- [ ] Tag installed, status **Tag live**
- [ ] `?sg_test=1` form test shows as a test lead
- [ ] A ground-truth source connected (CRM, lead inbox or owner count)
- [ ] The test lead matched end to end (Tracking → Accuracy → tests)
- [ ] Your app gets `lead.created` webhooks for the client
- [ ] Outcomes flow back (`POST /outcomes` or a CRM connection)
- [ ] 14 days later: **Accurate ✓**
