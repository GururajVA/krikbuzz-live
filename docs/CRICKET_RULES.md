# Cricket and provisional prediction rules

M2 implements the cricket subset below. The prediction rules are provisional and remain planned. Preserve any subsequently supplied competition rules and exact HTTP or WebSocket contract. See [requirements](REQUIREMENTS.md) and the [API contract](API_CONTRACT.md).

## Match setup

- A demo cycle is one T20-style match between two fixed eleven-player lineups with an explicit first batting side. Each side bats once, with a maximum of 120 legal deliveries and ten wickets. Use five designated bowlers in a fixed repeating rotation for each fielding side. An over has one bowler, adjacent overs have different bowlers, and each bowler can start at most four overs per innings. [ICC T20I playing conditions, clauses 13 and 17](https://images.icc-cricket.com/image/upload/prd/rz8dfczzfiwa0pwzmcs3.pdf).
- An innings starts with the first two listed batters at opposite ends. Dismissals bring the next unused batter from that lineup unless the innings has ended.
- The public demo alias remains stable across cycles. Each cycle and each innings has its own immutable UUID, so the alias denotes the current cycle and prior cycles retain their identities. Over ordinals start at one per innings. A prediction, settlement, scorecard replay and leaderboard must remain scoped to the resolved cycle. Reject stale writes that identify a previous cycle as current. A retry against its original immutable identity can return an existing record under the rules below.
- The first batting side alternates each cycle. The second innings and next cycle open in the next scheduled delivery transaction. A normal slot is due two seconds after the previous attempt, including across innings and match boundaries. Both transitions follow the persisted schedule without a browser request.

## Delivery scoring

Store an attempt even when it does not advance the legal-ball counter. The attempt ordinal starts at one in each innings and uniquely identifies a delivery in that innings. The public ball sequence advances once per committed attempt across the entire match stream. Innings and result transitions are included in the ball snapshot. Derive the over count from legal deliveries. A sixth legal delivery completes its over, and the next attempt belongs to the next over if the innings continues. Several illegal deliveries may leave the displayed over count unchanged. [MCC Laws 17, 21 and 22](https://www.lords.org/getmedia/a4ef9f77-2a25-4f5b-a286-4601f08e6334/Laws-of-Cricket-2017-Code-4th-Edition-%282026%29_5.pdf).

| Attempt | Innings and bowler legal balls | Batter balls faced | Scoring |
| --- | --- | --- | --- |
| Legal | +1 | +1 for the pre-delivery striker | A dot, batter runs, byes or leg byes. Wides and no-ball extras are zero. |
| Wide | +0 | +0 | One automatic wide plus any completed running runs, all in the wide extras component. The striker receives zero runs. |
| No-ball | +0 | +1 for the pre-delivery striker | One automatic no-ball extra plus any batter runs, byes or leg byes. Wide extras are zero. |

The batter balls-faced column follows the selected scorer convention. The delivery can count as faced by a batter while remaining outside the bowler and innings legal-ball totals. [NSW Cricket Umpires’ and Scorers’ Association manual](https://nswcusa.cricketnsw.com.au/app/uploads/2020/05/Scorers-Manual-030821-w-sheets.pdf#page=47).

- One attempt has at most one run source among batter runs, byes and leg byes, plus any applicable automatic extra. Credit byes and leg byes as extras. A boundary in this subset is a four or six off the bat with zero completed running runs. Non-boundary scoring can include zero to three completed running runs. Store boundary and completed running information explicitly so the scorecard and strike can be derived separately.
- The team total is the sum of batter runs and all extras. Credit batter runs and a recorded boundary to the pre-delivery striker. The bowler concedes batter runs, wide extras and no-ball extras. Byes and leg byes affect the team total only. [ICC T20I playing conditions, clauses 18, 19 and 21–23](https://images.icc-cricket.com/image/upload/prd/rz8dfczzfiwa0pwzmcs3.pdf).
- Exchange the ends after an odd number of completed running runs. The automatic penalty for a wide or no-ball, and boundary runs, contribute no exchange. Process any dismissal and replacement after the completed-run exchange. If the sixth legal ball ends the over and play continues, switch the direction of bowling. A single on the sixth ball therefore leaves the same batter facing next over when neither batter is dismissed. [MCC Laws 17 and 18](https://www.lords.org/getmedia/a4ef9f77-2a25-4f5b-a286-4601f08e6334/Laws-of-Cricket-2017-Code-4th-Edition-%282026%29_5.pdf).
- Record bowled, caught and LBW only for the pre-delivery striker on an ordinary legal ball with zero runs. Credit the bowler and place the next batter at the vacated end. A catch always uses the striker’s original end for the replacement. For the supported run out, a fielder dismisses either batter while attempting an additional run before they cross. Count the completed runs before that attempt, rotate for those runs, remove the dismissed batter from the resulting end, and credit no bowler wicket. Record the dismissed batter and, for a catch or run out, the participating fielder. A run out is supported on a legal ball, wide or no-ball. Keep the automatic extra where applicable. [MCC Laws 18, 21, 22 and 32–38](https://www.lords.org/getmedia/a4ef9f77-2a25-4f5b-a286-4601f08e6334/Laws-of-Cricket-2017-Code-4th-Edition-%282026%29_5.pdf).
- A no-ball sets a pending free hit for the next attempt, whoever is on strike. An additional wide or no-ball leaves it pending. The next legal attempt consumes it. Run out is the only dismissal supported on a free hit in this subset. Discard pending free-hit state on innings completion. [ICC T20I playing conditions, clause 21.19](https://images.icc-cricket.com/image/upload/prd/rz8dfczzfiwa0pwzmcs3.pdf#page=36).

## Innings and match completion

End the first innings at ten wickets or 120 legal deliveries. Set the chase target to its final total plus one. End the chase immediately when the target is reached, on the tenth wicket, or on the 120th legal delivery. At chase completion the batting side wins by `10 − wickets lost` if it reached the target. Otherwise the defending side wins by the difference in totals if ahead, or the match is tied if the totals are equal. The demo records a tie and advances to the next cycle. [ICC T20I playing conditions, clauses 13 and 16 and Appendix F](https://images.icc-cricket.com/image/upload/prd/rz8dfczzfiwa0pwzmcs3.pdf).

For a winning attempt, count an automatic extra first. If that extra reaches the target, no later action in that attempt adds runs or a wicket. If the winning score is a boundary before the winning run is completed, credit its full allowance. Otherwise stop counting running runs at the winning total and ignore any proposed later dismissal. Persist the adjudicated outcome so replay produces the same result. The terminal legal ball still counts. An extra winning the match before the sixth legal ball can leave an incomplete over. [ICC T20I playing conditions, clauses 16 and 21–22](https://images.icc-cricket.com/image/upload/prd/rz8dfczzfiwa0pwzmcs3.pdf).

Use integer run and legal-ball counts in calculations. Display `1.4` for ten legal balls, meaning one over and four balls. Current run rate is `6 × runs / legal balls`. It is unavailable before the first legal ball, even if there are extras on the board. Required run rate during an active chase with balls remaining is `6 × (target − runs) / (120 − legal balls)`. Stop displaying a required rate after the result. Round for presentation only. The same denominator distinction applies to bowler economy and batting strike rate. Use `6 × conceded runs / bowler legal balls` and `100 × batter runs / balls faced` respectively, with an unavailable value for a zero denominator.

## Over predictions and ranking

### Window and concurrent submission

1. Give the upcoming-over window a cutoff before its first attempt. The planned prediction milestone must open the window during the previous over if a longer prediction interval is needed, so it preserves M2's delivery cadence. Store a fixed cutoff as a database timestamp when the window opens. Coordinate initial and rollover windows against the same rule once the prediction contract is settled.
2. Authorize the user and validate the resolved cycle, innings, over and selected bucket. In the submission transaction, acquire `FOR SHARE` on the over row. An exact retry of the same authenticated user, immutable window and bucket returns the existing record without a write, even after the deadline. A different bucket for that user and window conflicts with the original choice.
3. For a new entry, once the shared lock is acquired, compare database `clock_timestamp()` with the persisted cutoff. Require a live cycle and a window that is open, has zero attempts and satisfies `clock_timestamp() < cutoff`. Equality rejects. A client countdown is advisory. A unique constraint on user and window arbitrates concurrent same-user inserts. On a conflicting insert, read the committed record to distinguish an identical retry from a conflicting choice.
4. The first attempted delivery and terminal over transitions take `FOR UPDATE` on the same over row. The first attempt marks it locked in the delivery transaction, even for a wide or no-ball. Shared submission locks allow independent users to submit concurrently while the exclusive transition coordinates with all of them. Keep transactions short. A missed cutoff during an outage stays missed when the simulator resumes. [PostgreSQL row locks](https://www.postgresql.org/docs/17/explicit-locking.html#LOCKING-ROWS), [PostgreSQL current time functions](https://www.postgresql.org/docs/17/functions-datetime.html#FUNCTIONS-DATETIME-CURRENT).

### Settlement and ranking

| Bucket position | Completed over’s team runs |
| --- | --- |
| 0 | 0–5 inclusive |
| 1 | 6–10 inclusive |
| 2 | 11–15 inclusive |
| 3 | 16 or more |

Sum committed team runs in the over, including all extras on all attempts, when its sixth legal delivery commits. The actual bucket is determined before settlement, including when that delivery finishes the innings or match. A correct bucket earns 10 points, an immediately adjacent bucket earns 5, and any other bucket earns 0. Adjacency follows bucket order and does not wrap. An innings ending with fewer than six legal deliveries in its last over voids that over’s predictions. A void produces no points and does not count as a settled prediction for ranking.

Settle each prediction once and publish ranking changes after commit. A cycle leaderboard contains users with at least one settled prediction in that cycle, including settled zero-point answers. It sums points across that cycle’s innings. Sort by points descending and use user UUID ascending for stable display order among equals. If rank is displayed, equal points share a rank and the next rank skips the occupied positions. History stays associated with its cycle across alias rollover.

## Deterministic simulation

The fixture stores its roster and order, seed, rule and generator versions. The innings snapshot records the batters at the crease, bowling rotation, recent deliveries and pending free hit. The match stores its next due time. The weighted generator keys each result to the cycle seed, innings number and attempt ordinal. A fresh process can reproduce the same outcome for an uncommitted attempt. The generator samples more dots and singles than boundaries, with occasional extras and wickets. It can generate run outs on legal attempts, while the reducer also supports run outs on wides and no-balls. The simulator resumes one overdue slot and schedules the next attempt two seconds later. Tests inject a clock and scripted outcomes to exercise rare cases.

The demo excludes DLS, rain and abandonment, Super Overs, substitutes and retirements, field settings and fielding restrictions, in-progress run crossing, overthrows, short runs, penalty runs other than the automatic extras, non-delivery dismissals and wicket types beyond the supported subset. It simulates adjudicated delivery outcomes. Umpiring physics and reviews are outside this model.

## Worked examples

Start the over with A on strike and B at the other end. C is next to bat. Each row is a delivery attempt.

| Attempt | Outcome | Legal balls in over | Over runs so far | Next striker |
| --- | --- | --- | --- | --- |
| 1 | Wide, no running | 0 | 1 | A |
| 2 | A runs one off the bat | 1 | 2 | B |
| 3 | No-ball, B hits four | 1 | 7 | B |
| 4 | Wide, one completed run. Free hit stays pending. | 1 | 9 | A |
| 5 | Two byes on the legal free hit | 2 | 11 | A |
| 6 | A bowled on a legal ball | 3 | 11 | C |
| 7 | C faces a legal dot | 4 | 11 | C |
| 8 | C runs three off the bat | 5 | 14 | B |
| 9 | B runs one. Running and end-of-over changes cancel. | 6 | 15 | B |

The 15 runs comprise A’s 1, B’s 5, C’s 3 and 6 extras. The bowler concedes 13 runs and takes one wicket. A, B and C face 3, 2 and 2 balls respectively. The over locks on attempt 1 and settles in bucket 2 after attempt 9. Bucket 2 scores 10, buckets 1 and 3 score 5, and bucket 0 scores 0.

| Case | Expected result |
| --- | --- |
| After ten legal balls, 14 runs have been scored. | The display shows `1.4` overs and a run rate of 8.4. |
| A is on strike, A and B complete one run off the bat and A is run out attempting a second before they cross. The over continues. | Count one batter run for A and one team wicket. A had moved to the non-striker end after the completed run. C enters there, B takes strike, and the bowler has no wicket credit. |
| Chasing 151, the side is 150 for six with five legal balls in the current over. A wide is called. | Score 151 for six, win by four wickets and void the five-legal-ball over. If the winning run had been off the sixth legal ball, settle instead. |
| Chasing 151, the side finishes at 150 after its 120th legal ball. | Record a tie and settle the last over. At 149 after the same ball, the defending side wins by one run. |
| A valid window’s cutoff is 12:00:10.000 UTC. A new entry’s post-lock check is exactly 12:00:10.000. | Reject the new entry, even if the bowler has yet to deliver. At 12:00:09.999 an otherwise eligible entry can be accepted. |
| A user picked 11–15 before cutoff and resends the same choice after settlement. | Return the previously committed prediction without a write. A different choice conflicts. A request pointing at an unopened future over cannot create a window. |
| A new cycle begins under the stable alias. | Its two innings use new UUIDs, and its leaderboard starts without points from the previous cycle. Retry and replay use the original cycle identity. |
