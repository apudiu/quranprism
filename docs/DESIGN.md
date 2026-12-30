# The design system

How every screen looks and behaves. Binding, like `docs/prd/DECISIONS.md`. **It is settled topic by topic with the product owner,
and nothing is settled yet.** Until a topic is settled, a screen takes the parts of `packages/ui` as they are and invents no look.

## How a topic is settled

1. Read what standards, research and the large design systems say. It goes to `docs/DESIGN-RESEARCH.md`, with links, strongest
   ground first: a standard (WCAG 2.2), usability research, the practice of large design systems.
2. Show the product owner two or three ways on a real page, with a recommended one and its reason.
3. Write the answer here: a table "Take | For", then short numbered rules. Each rule names its ground, or says that it is our own choice.
4. Bring the parts in `packages/ui` in line. A screen puts parts together; it has no colour, size, radius, shadow or animation of
   its own. What is missing is added to `packages/ui` first, and here.

What holds already, from decisions: the player stays visible while browsing, and the look is our own (D13). Nothing interrupts listening
(D1). The goal is WCAG 2.2 AA (`LOC-*` and the PRDs say more for single screens).

## Topics

| # | Topic | State |
|---|---|---|
| 1 | The look: page, lines, colours, light and dark | open |
| 2 | The top of a page | open |
| 3 | Font sizes, and the fonts of Arabic and of each script | open |
| 4 | Spacing | open |
| 5 | Buttons | open |
| 6 | Lists and tables | open |
| 7 | What opens: menus, questions, dialogs, sheets | open |
| 8 | Messages | open |
| 9 | Forms | open |
| 10 | Motion | open |
| 11 | The player: always in sight, what it shows, on a phone and on a desktop (D13) | open |
| 12 | Arabic and translation side by side, right to left | open |
| 13 | Phone and desktop | open |
