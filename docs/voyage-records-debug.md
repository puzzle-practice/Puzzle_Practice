# Voyage debug exports

Debug mode shows a preview before copying or downloading a single voyage. All three use the same positive list of event types; unrecognised lines are omitted by default.

Included:

- Dates, timestamps and the selected voyage's arrival message.
- Fray starts, pirate and enemy elimination messages (including multiword and numbered NPC names), winners and survivor counts.
- Combat-start team sizes or participant lists, knockouts and team outcomes, for all three voyages.
- Station-period warnings used by the parser, such as rustling in coffins.
- Woodhallow transformation counts, wave/foraging timers, individual abandonment, officer retreat orders and return-to-vessel announcements.
- Cursed Isles forage/wave transitions, boarders disembarking, thrall gain/loss and both recall-order wordings.
- Vampire Lairs recall orders and the return-to-ship announcement.
- Chests taken aboard, abandoned, reclaimed or tossed overboard, including combined reports listing several chest types.
- Victory, defeat, retreat, return and crew-recall events.
- Booty division and vessel departure, which stop the parser reading further loot.

Vessel names and free-text suffixes on recognised retreat/return markers are removed. Date headers are generated from parsed numeric dates. Pirate and NPC names needed to reconstruct the crew and frays remain. The original filename and local file path are not included in copied or downloaded content. Download names contain only the voyage, ocean and timestamp.

Chat, tells, crew/flag chat, broadcasts, login/logout notifications, busy responses, puzzle feedback, unknown messages and untimestamped text are omitted. An unfamiliar event must get an explicit rule and a regression test before it can be exported; never add a general free-text fallback. Reconstruction tests cover all three voyages.

Each export starts with a diagnostic summary written as `#` comments, so it can still be read by the voyage parser. The summary contains the current parsed voyage, ocean, crew size and identified pirates; chest totals and score formula; recorded frays, inferred/observed wins, losses, survivors and deaths; winner-list pirate counts; and elimination counts and names outside the inferred crew. Those outside the inferred crew may be NPCs or unidentified pirates and are evidence for manual review, not automatically added to the crew.

Run length is measured from arrival to the last included voyage event. A departure or booty-division marker confirms the endpoint; otherwise it is labelled a recorded span that may be shorter than the full voyage. Missing dates produce an unknown duration, and later private chat never extends the displayed span. Times are the chatlog clock, whose timezone is not recorded. Checks call out inconsistent crew counts or scores, missing start/end evidence, and wins inferred across log gaps. These are parser diagnostics, not verified records.

The summary also includes combat-start team sizes in the original side order, the run's exclusion status under the current global-record rules, and counts of kept/omitted timestamped events. Retreat evidence missed by the current result parser is highlighted for review. When chests were tossed overboard, a note clarifies that loot totals count chests taken aboard, rather than the final contents of the ship's booty. Displaced chests may have been aboard before this voyage, so those messages are preserved without subtracting them from its haul.

Full-booty formats were compared in `rsrc/en/i18n/sea/vessel.properties` from the official Ice build `20261211153607`, live build `20261217034947` and Ice build `20261221113141`. The December 11 bundle has `m.won_commods` and `m.won_commods_didnt_fit`: separate taken-aboard and abandoned reports. The later builds retain those keys and add `m.won_commods_some_didnt_fit` (plural), its `.1` singular variant, and four `m.chests_tossed_for_*` messages. The partial-payout suffix ends in `as the booty is full!`; it is not just a bare abandonment count. Both versions, combined chest lists, raw Woodhallow names and the shortened suffix are supported. Only the amounts explicitly taken aboard contribute to the haul.

The chest-priority change is documented in the [December 13 Ice notes](https://yppedia.puzzlepirates.com/Ice_Ocean_changelog/2026) and [December 17 live release notes](https://yppedia.puzzlepirates.com/Release_2026-12-17). The pre-change bundle is available at [the official December 11 build](https://gamemedia.puzzlepirates.com/ice/yoclient/20261211153607/code/yohoho-boot.jar); the later bundles were inspected in the installed live and test clients. Regression cases use the rendered message formats, including both chest orders and all-abandoned payouts.

The additional event formats were checked against the local English game message bundles (`client/werewolfisle.properties`, `client/vampirelair.properties`, `client/cursed.properties`, `sea/seamonster.properties`, and the general/sword/boxing puzzle bundles). Flavour dialogue, ordinary puzzle feedback and general login/logout messages remain excluded.

Individually ignored runs still count toward the voyage count, chest totals, chest share and expected familiars. They are excluded from the history table, personal records and record submissions. Users can restore them from Ignored runs.
