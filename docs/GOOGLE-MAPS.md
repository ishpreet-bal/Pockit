# Google Maps for Plan a trip: setup

Pockit works without Google: place search, routes and the map use free
OpenStreetMap services. Those have no uptime promise and their toll and highway
avoidance is limited, so production should use Google for **search and routing**.
The map picture itself stays on OpenStreetMap tiles, served through Pockit's own
server (`/api/map/tiles`), so no Google key ever reaches a browser or the app.

## What the code uses

| Pockit feature | Google API | Called from | Key |
|---|---|---|---|
| Searching for a place or address | Places API (New): Text Search | server (`src/lib/trip/routing.ts`) | `GOOGLE_MAPS_API_KEY` |
| Distance, time, tolls, avoid tolls/highways, other routes | Routes API: Compute Routes | server | `GOOGLE_MAPS_API_KEY` |
| "Use my location" → street address | Geocoding API (reverse) | server | `GOOGLE_MAPS_API_KEY` |
| A Google-drawn map (optional, not built yet) | Maps JavaScript API | browser | a separate **browser** key |

Only one key is needed today: a **server key**. The browser key is only for a
future switch to a Google-drawn map, and must never be the same key.

## Steps

1. **Project.** Go to console.cloud.google.com, then create a project
   (for example "Pockit maps"). Use a project only for this.
2. **Billing.** Go to Billing and link a billing account. Google requires one,
   even if usage stays within the free monthly allowance.
3. **Turn on the APIs.** Go to APIs & Services, then Library, and enable:
   - Places API (New) (not the legacy "Places API")
   - Routes API
   - Geocoding API
   - Maps JavaScript API, only if you'll build the Google-drawn map later.
4. **Server key.** Go to APIs & Services, then Credentials, then Create
   credentials, then API key. Name it "Pockit server". Then restrict it:
   - **API restrictions:** restrict the key to Places API (New), Routes API and
     Geocoding API, and nothing else.
   - **Application restrictions:** "None". Vercel's servers don't have fixed IP
     addresses, so an IP restriction would block Pockit itself. The API
     restriction, the key being server-only and the quotas below are the
     protection.
5. **Quotas and alerts.**
   - In each API's Quotas page, set a daily cap that fits your users. Pockit
     also limits each person to 120 searches and 120 routes an hour.
   - In Billing, then Budgets & alerts, set a monthly budget with email alerts
     (for example at 50%, 90% and 100%).
6. **Add the key to Vercel.** Go to the project, then Settings, then
   Environment Variables, and add `GOOGLE_MAPS_API_KEY`:
   - For **Production**: the server key.
   - For **Preview** and **Development**: ideally a second key from a separate
     test project with low quotas, so testing can't spend production's
     allowance.
   - Mark it **Sensitive**, then redeploy. It is read on the server only (no
     `NEXT_PUBLIC_` prefix), so it is never sent to browsers or the app.
7. **Local development.** Put a test key in `.env.local`, which git ignores.
   Never put a key in `.env.example`, in code, or in a commit.
8. **Check it.**
   - In Plan a trip, search for "350 5th Ave, NYC". The result should be the
     exact address.
   - Plan a route that has a toll road (for example Toronto to Oshawa uses the
     407 ETR), then turn on "Avoid tolls". You should see a toll-free route, or
     a note saying every route Google found uses tolls, with the estimated toll.
   - "Other ways to go" should list alternatives.

### Optional, later: the browser key

Only if the map is switched to the Maps JavaScript API:
- Create a second key, "Pockit browser", restricted to the **Maps JavaScript
  API** only.
- Restrict its application to **websites**: your production domain(s) and
  preview domain pattern.
- Add it as `NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY`. A browser key is public by
  design; its restrictions are what protect it.

## Cost

Google bills per request, per product ("SKU"). Each SKU has a free monthly
allowance: 10,000 calls for Essentials SKUs, 5,000 for Pro and 1,000 for
Enterprise. This replaced the old $200 monthly credit on 1 March 2025.
- Place search uses **Places API Text Search Pro**: 5,000 free a month.
- Which Routes SKU a request bills under depends on what it asks for. Pockit
  asks for toll information and alternative routes, which can move a request
  into a higher tier than a plain route. Check the current list before launch.

How Pockit keeps the count down:
- searching starts after a short pause in typing, not on every keystroke;
- a route is fetched only when both places are chosen or an option changes;
- each person is capped per hour.

Prices change. These are the official pages:
- Pricing overview: https://developers.google.com/maps/billing-and-pricing/overview
- Pricing by SKU: https://developers.google.com/maps/billing-and-pricing/pricing
- Pricing categories (Essentials / Pro / Enterprise): https://developers.google.com/maps/billing-and-pricing/pricing-categories
