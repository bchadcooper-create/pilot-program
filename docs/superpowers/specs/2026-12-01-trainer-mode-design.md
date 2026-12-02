# Trainer Mode: proof of concept (design)

Dec 1 2026. Status: awaiting Chad's approval. Target: something Leroy can use in a real session on the evening of Dec 2.

## Why this exists

Chad's personal trainer, Leroy, asked for it. He wants to run a client's session from his own phone: pick the client, log their sets and reps while they lift, capture their form, and hand the whole thing to them at the end. The client trains instead of thumbing through an app, and still walks away with a record.

The business reason is distribution. A trainer who runs sessions this way has a reason to put every client on FCF, and the client is the paying customer. If it works with one trainer it may work with many, with a cut back to the trainer for bringing them. None of that is being built yet.

## What this proof of concept is testing

One question: **will a trainer actually use this in the middle of a real session, and is what lands in the client's app worth paying for?**

Not whether trainers will switch scheduling tools. Not whether the economics work. Those come later and only matter if the answer here is yes.

## Goals

- Leroy picks a client and sees their recent lift history before starting, so he knows where to set the bar.
- He logs the session on the existing workout screens.
- He writes a note the client will read.
- He takes photos during the session.
- One tap at the end puts all of it in the client's account.
- The client opens FCF and finds the session, the note and the photos in their own history, attributed to Leroy.

## Non-goals (deliberately out of this pass)

Video. Scheduling and availability. Billing, referral tracking, trainer payouts. The per-client sharing checkbox matrix. More than one trainer per client. Civilian branding and de-aviation of the wording. Writing sessions to Apple Calendar.

## Anti-goals (things that would make this a failure even if it works)

- **A trainer ever seeing a pilot client's FAA medical section.** That data is local to the device by design and must stay out of every trainer surface, not merely default to off.
- **A training session silently appearing in the Crew social feed.** A session between two people is private unless the client posts it.
- **A client's session counting toward the trainer's own stats.** Streaks, badges, leaderboards and trends all belong to whoever did the lifting.
- **A client being linked to a trainer without clearly agreeing**, including agreeing that the trainer will see their workout history.

## Constraints

- Ships as a web update. The iOS app loads the live site, so no App Store version is involved and Leroy on 1.2 gets it automatically. 1.3 stays in review untouched.
- Photos reuse the existing capture path, a plain file input that opens the iOS camera. No native code.
- Video has no support anywhere in the app today and would need a new upload path and a player. Hence the non-goal.
- Terminology stays aviation-flavoured for now. Leroy will see Taxi and Takeoff as workout phases. Accepted ugliness for a proof of concept, and he is being warned in advance.

## Approaches considered

**1. Trainer logs in their own account, session copied to the client.** Rejected. It pollutes the trainer's own history and stats with lifts they did not do, and leaves two copies of one session with no clear owner.

**2. Trainer mode writes straight into the client's rows, with a row-level security policy permitting it.** Rejected. It needs a standing policy that lets one user write another user's workout rows. Too blunt, and the kind of thing that is hard to narrow once other code depends on it.

**3. Trainer mode writes through a small set of SECURITY DEFINER functions, each of which checks for an active trainer-client link first.** Chosen. The permission lives in four named functions rather than in a table-wide policy, every write is checked against a link the client approved, and nothing else in the app gains new powers.

## Data model

```
trainers            user_id PK, enabled bool, created_at
                    One row per trainer. Set by Chad by hand for now.

trainer_clients     trainer_id, client_id, status ('pending'|'active'),
                    invited_at, approved_at. PK (trainer_id, client_id).
                    Same shape as crew_follows, which already works.

trainer_photos      id, session_key, trainer_id, client_id, path, created_at.
                    Files go in the existing crew-photos bucket under a
                    trainer/ prefix. Readable by the trainer who took it and
                    the client it belongs to, nobody else.
```

Workout notes need no migration. `workout_sessions.session_data` is jsonb, so the note is a field inside it. That also gives every member notes on their own workouts, which Chad wants regardless of trainer mode.

## Functions (all SECURITY DEFINER, all checking the link)

- `trainer_roster()` returns the calling trainer's active clients.
- `trainer_client_history(p_client, p_limit)` returns that client's recent sessions. Refuses without an active link.
- `trainer_save_session(p_client, p_session_key, p_session, p_note)` writes one session to the client's account. Refuses without an active link.
- `trainer_invite_client(p_email)` creates a pending link.
- `client_respond_invite(p_trainer, p_accept)` the client's approval, callable only by the client.

## Flow

**Linking.** Leroy invites by email. The client sees a request with plain wording about what the trainer will be able to see, and accepts or declines. Nothing is shared until they accept.

**Running a session.** A Trainer item appears in the menu for anyone with a `trainers` row. It opens a roster. Tapping a client shows their recent sessions and key lifts, and a Start Session button. From there the existing workout screens run as normal with a persistent banner naming the client, so there is no doubt whose session this is. Finish writes it to the client.

**Receiving it.** The client opens FCF and the session is in their history, badged as logged by their trainer, with the note and photos attached.

## Left to the builder

- Whether the banner is enough to stop a trainer logging their own workout into a client's account by mistake, or whether finishing needs a confirmation naming the client.
- Exact layout of the roster and client pages.
- Whether the existing crew-photos storage policies allow a trainer/ prefix or need extending.
- How far back the history view reaches and which lifts it surfaces first.

## Open, not blocking

Leroy's account email, once he signs up. Chad is the volunteer client for the first test.
