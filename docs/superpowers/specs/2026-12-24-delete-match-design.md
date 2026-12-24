# Deleting a match, and never making it twice

**Status:** approved 2026-12-24, with "owners only"

## Why

A match started by mistake stays for good: it counts towards career stats and league tables, and
parents see it on the club's public page. Abandoning keeps it on record. A double tap, or a second
press after the signal drops, can also make the same match twice.

## Approaches

- **Delete for good (picked).** Simple, and what "started by mistake" calls for. The cost: no undo,
  so it asks first and only owners can do it.
- **Hide and restore.** Safer, but every list, table and stat has to know about hidden matches.
- **Hide abandoned matches.** No new action, but an abandoned match really happened and should
  stay on record.

## What it does

- **Who:** club owners only. Scorers and viewers aren't offered it, and the API refuses them.
- **Where:** "Delete match" at the bottom of "Match details". Also "Delete it instead" where the
  live screen asks about abandoning, since cards for live and upcoming matches open that screen.
- **Asks first:** names the match and what goes with it ("3 goals and 1 card go with it…"), says it
  can't be undone, and starts on "Keep it".
- **On another scorer's phone:** "This match was deleted", and its queued changes for that match
  are dropped. Only the API saying "Match not found" counts. Any other 404 (Railway answers one for
  every address while the API is down) keeps the queue.
- **An old public link:** "This match could not be found."
- **No duplicates:** the form sends an id with each request. The same request again gives back the
  match already made; a changed form is a new request. Start and Save stay locked until the next
  page opens.

## Not included

Restoring a deleted match, deleting several at once, and deleting teams or competitions.
