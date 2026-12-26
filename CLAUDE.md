# Hollo

<!-- hollo:engine-first. Written in hollo-engine (rules/engine-first.md) and the same in every Hollo product. Change it there; `npm run products -- --write` brings it here. -->
## The engine comes first

Every Hollo product stands on one engine, the repository `hollo-engine`. It holds the characters and what they wear, light and materials, land, plants, sea and weather, walking, camera, touch and keys, sounds, and balls and physics. Before you build something in this repository:

1. **Look there first.** Its README lists what there is. If the engine has it, use it and do not write it again here.
2. **Decide where it belongs.** What only this product needs (its rules, its screens, its levels) is built here. What another Hollo product could need too (a movement, a material, a sound, a physical thing, a control, anything about a character) is built in the engine and brought here from there.
3. **Characters, their clothes and their movements are never changed here.** That is always done in the engine.
4. **Files that came from the engine are not edited here.** They are replaced the next time it is brought over. Change them in the engine and move to its new version.
5. **If something general has to begin here** because it is urgent, say so to the user and in the pull request, under "Belongs in the engine", so that it is moved.
6. **Something is missing or wrong in the engine?** Tell the Hollo engine project what this product needs. If you cannot reach it, tell the user, in words they can pass on.

This product stays at one exact version of the engine until somebody moves it on purpose and its own tests pass. Moving a live product to a new version is the user's decision.
<!-- /hollo:engine-first -->
