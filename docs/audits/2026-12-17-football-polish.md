# Football polish audit — 2026-12-17

**What this is.** A walk through every football flow on the local stack (test
database, mobile viewport 375×812), as a new club owner would use it:

- sign in and set up a club;
- create teams and a squad, then a match;
- score it live, then pause it and blow full time;
- view the match page and the public match page;
- view the team, player and competition pages and the league table;
- turn on the public club page and open it;
- open an invite link and check the offline page;
- a desktop-width spot check.

Every item below was seen in the app or confirmed in the code. File references
point at where the fix starts.

**How it's ranked.**

- **P0:** wrong data, or a core job you can't do at all.
- **P1:** a core flow works but lets the user down.
- **P2:** polish.
- **P3:** nits.

Within each tier, items are in rough fix order.

**Not covered:** a real offline run (the service worker isn't active in dev),
two scorers on one match, Google sign-in, photo upload, a screen-reader pass,
and real phones.

---

## P0 — wrong data or a blocked job

1. **The new-match wizard copies the first team into the second.**

   With fewer than two teams, the wizard shows one `TeamRegistrationForm` for
   "first team" and then the same mounted instance for "second team". Its
   state is never reset, so the second form opens pre-filled with the first
   team's name, colour and players. Tapping through creates two identical
   teams with duplicate players, and the pickers can't tell them apart.

   - Where: `apps/web/src/app/matches/new/page.tsx:95`.
   - Fix: key the form by team count, or reset it after `onDone`.

2. **Only the last event can be undone.**

   A wrong goal from ten minutes ago stays on the scoreboard for good. Timeline
   rows aren't tappable, and Undo only removes the latest event. The API
   already has `POST /api/matches/:matchId/events/:eventId/void`, but the web
   app never calls it.

   - Where: `apps/web/src/app/matches/[id]/live/page.tsx:187`.
   - Fix: make timeline rows open a "Remove this event" confirmation that
     calls the void endpoint.

3. **Nothing can be edited or removed after it's created.**

   You can't rename a team, player or competition. You can't change a team's
   colour, set or change a shirt number, or take a player off a roster. A typo
   is permanent.

   The API already supports all of these:

   - `PATCH /api/teams/:id`
   - `PATCH /api/players/:id`
   - `PATCH /api/competitions/:id`
   - `DELETE /api/teams/:id/roster/:playerId`

   The web app only edits club settings and a match's competition. The team,
   player and competition pages have no edit controls at all.

4. **Derived stats show nonsense.**

   A player who scored once and had no shots recorded shows _Conversion 0%_
   and _Shot accuracy 0%_. There are two causes:

   - A division by zero returns 0 (`packages/sport-engine/src/engine/expr.ts:135`).
     It should return "no value" and render as "—".
   - A goal isn't counted as a shot, so `goal / shot` is wrong at every tier.

   Both stats are marked `tiers: ['ADVANCED']`
   (`packages/sport-engine/src/config/football.ts:194-210`), yet they appear
   after a BASIC match.

5. **The public club page shows no scores.**

   Recent matches show a "COMPLETED" pill where the result should be. The
   public profile endpoint returns matches without scores, because scores are
   derived from events and nothing computes them here.

   - Where: `apps/api/src/orgs/orgs.service.ts:162-175` and
     `apps/web/src/app/o/[slug]/page.tsx:138`.

---

## P1 — core flows that let the user down

6. **Shared links look generic.**

   Only the root layout sets metadata (`apps/web/src/app/layout.tsx:53`).
   `/m/[id]` is a client component, so a crawler sees "Loading match…". A
   match shared on WhatsApp previews as "Bleachers" instead of
   "Rovers 1–1 United · FT". `/o/[slug]` renders on the server but has no
   metadata of its own either.

   - Fix: `generateMetadata` on both pages, plus a dynamic OG image for
     matches.

7. **A match can't be given a date, time or venue.**

   "Save as scheduled" uses the current time, and match cards display a venue
   that can never be entered. `start()` sends neither field.

   - Where: `apps/web/src/app/matches/new/page.tsx:58-67`.

8. **"Share" doesn't share.**

   The share icon is a `Link` that opens the public page in a new tab. It
   doesn't open a share sheet or copy a link, so to send the match to parents
   the scorer has to copy the URL out of the browser. In the installed PWA,
   that new tab opens outside the app.

   - Where: `apps/web/src/app/matches/[id]/live/page.tsx:216-223`.
   - Fix: Web Share API with a copy-link fallback.

9. **Clock actions need a signal.**

   Recorded events go through the offline queue. Pause, the period pills and
   full time don't: they post straight to the API
   (`apps/web/src/lib/hooks.ts:307-311`). With no signal they fail, and the
   screen shows the raw error message
   (`apps/web/src/app/matches/[id]/live/page.tsx:269-270`). Pitch-side is
   where signal drops.

10. **Half-time isn't modelled.**

    The Half 1 / Half 2 pills switch period instantly, with no confirmation,
    and the clock keeps running through the break.

    - Where: `apps/web/src/app/matches/[id]/live/page.tsx:279`.

11. **Match minutes are rounded down, and there's no stoppage time.**

    At 0:53 the clock shows 0'. The formula is duplicated in
    `apps/web/src/lib/utils.ts:17` and `apps/web/src/app/m/[id]/page.tsx:46`.
    Football convention is to round up (0:53 → 1'), and minutes past 45 or 90
    should read 45+2'.

12. **Failed requests fail silently.**

    When `/api/players` fails, every name on the match page becomes "Player"
    (`apps/web/src/app/matches/[id]/page.tsx:75-76`). When team stats fail,
    the "This season" block simply isn't there. Neither shows an error or a
    retry. Both happened during this audit on a flaky connection.

13. **The public-page switch renders wrong.**

    The knob has no left anchor, so when on it overflows the track, and when
    off it sits slightly out of place. It also has no accessible label.

    - Where: `apps/web/src/app/org/page.tsx:99-111`.

14. **Club settings can be unreachable.**

    The only link to `/org` (invites, logo, public page) is inside the club
    switcher, and the switcher only renders when the account has more than
    one membership.

    - Where: `apps/web/src/components/page-header.tsx:39`.

15. **Competitions are hard to find.**

    The bottom nav has no entry for them, and the home section is hidden until
    one exists (`apps/web/src/app/page.tsx:84`). A new user never learns they
    exist.

16. **There's no public league table.**

    Parents can follow a match and a club, but not the table or top scorers.
    There is no public competition route or endpoint.

17. **Abandon is too easy to hit.**

    It uses the same 4-second two-tap as Full time, but its armed state is only
    a red tint on a 44×36 icon placed right next to Full time.

    - Where: `apps/web/src/app/matches/[id]/live/page.tsx:204-214`.
    - Fix: give it a labelled confirm, or move it into a menu.

---

## P2 — polish

**Live scoring**

- The live header overflows by 18px at 375px wide and clips the away badge.
- An assist shows as its own timeline row above its goal. It should read
  "Goal · Ade Bello (Chidi Okafor)".
- The "Team event" picker offers Assist and Substitution, which mean nothing
  without a player.
- The event picker sheet has no `role="dialog"`, focus stays behind it, and
  Escape doesn't close it.
- Undo gives no feedback about what it removed.

**Creating things**

- After a match or competition is created, the buttons re-enable while
  navigation is pending, which risks a double create
  (`apps/web/src/app/matches/new/page.tsx:68`).
- The lineup chips all start selected and strike through when tapped. There's
  no hint, no count and no `aria-pressed`.
- Squad entry:
  - It takes one tap per player.
  - Focus doesn't move to the new row.
  - Enter does nothing.
  - You can't paste a list of names.
- The new-competition form offers Knockout, Groups and Ladder, then says no
  table is generated for them. It also shows "Basketball · soon" and
  "Volleyball · soon".
- "League table" at creation is labelled "Round robin" on the competition page.

**Pages**

- Home: match cards flash 0–0 before the real score loads.
- Team page:
  - There's no badge or header block.
  - The add-player form sits above the roster.
  - Shirt numbers can't be set after creation.
- Player page:
  - It shows 18 tiles, including stats a BASIC match never records (Save,
    YC, RC, Foul).
  - Abbreviations (SoT, YC, RC) aren't explained.
- Players list: rows show no team or number, and there's no search.
- League table: only P, GD and Pts. W, D, L, GF and GA would fit at 375px.
- Result cards (team, competition, public club pages) show
  "COMPLETED · BASIC" instead of a date.
- Public club page:
  - Team names truncate to "Audi…".
  - Teams aren't tappable.
  - "Open Bleachers" appears twice.

**Settings and invites**

- The club switcher menu is see-through (nested `backdrop-filter`), so text
  bleeds through.
- Invite links:
  - The URL is truncated.
  - There's no Web Share.
  - No expiry is shown.
  - Revoking takes one tap.
- An invalid invite link is a dead end with no button home.

## P3 — nits

- The login page always shows "API: <url>" (`apps/web/src/app/login/page.tsx:293`).
- The sign-in code doesn't submit itself on the sixth digit.
- The header "+ Match" is a `<button>` inside an `<a>`.
- The empty home screen shows three create-match buttons.
- The Players empty state has no "Register a team" button.
- Player name and number fields:
  - They're labelled only by placeholders.
  - They have no `autocomplete="off"`.
- The sole owner is offered "Remove" on themselves.
- Settings says "Organization" where the rest of the app says "Club".
- Settings, team, player and competition pages have no back button.
- "BASIC" stat-tier jargon appears on match cards.
- The darkest colour swatch is nearly invisible on the dark background.
- Top-bar targets are 36px tall (44px is the usual minimum).
- The player match log uses `toLocaleDateString()`, which showed
  "12/17/2026" in a US-locale browser. "17 Dec" would read the same
  everywhere.

---

## Suggested order

1. **P0 1–4:** the wizard reset, removing any event, the edit screens and the
   stat maths. These are what a first real user hits in their first match.
2. **P0 5 and P1 6, 8, 16:** what parents see. Scores on the club page, link
   previews, a share button that shares and a public table. This is the growth loop.
3. **P1 9–11:** the clock, meaning offline clock actions, half-time and
   minutes.
4. The rest of P1, then P2 by area (live scoring, creation, pages).
