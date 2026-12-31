# P1: review (being written)

Reviewed at `0446938`. So far: 100,000 random setups are heard exactly as an own model of the PRD says. Faults seen, details follow:

1. A language or a Reciter changed after a jump or before "play": Ayahs of the joined passage are left out in the other languages (`machine.ts`, `begin`: `heard` says "heard" for what never sounded).
2. Any change of the setup during the Bismillah of an item that begins after Ayah 1 starts the item anew (`changeSetup`, `Math.max(1, 0)`).
3. After the end, `seek_file` and then a change of the setup ends at once, and the voice of the old Reciter can sound.
