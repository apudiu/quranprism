# The design system

How every screen looks and behaves, for listeners and for staff.

> **Locked.** A screen puts parts of `packages/ui` together. It has no colour, size, radius, shadow or motion of its own. What is
> missing is added to `packages/ui` first, and here; the lint rule `qp/own-look` refuses the rest. **A change of a rule is a decision of the product owner**, like
> `docs/prd/DECISIONS.md`.
>
> Sections 1 to 12 are the rules the owner chose. **What is marked "settled"** (sections 13 to 16, and the order of things in 12) was taken from
> research and usual practice while the owner was away, and waits for a look. The colours are the owner's choice (1.7).

The parts can be seen at `/design` of the admin app, in development only: one page for each kind, with an index on top. **Each part
has a name there** ("Primary, small", "Date field"), and that is what it is called when people talk about it. A new part comes onto
its page with a name of its own.

**Built on** Kobalte (behaviour of what opens: focus, keyboard, screen readers), Tailwind 4 with its own colours, sizes and shadows
switched off, Lucide icons, and three typefaces that we serve ourselves (3.6). Not on a ready-made system. **Goal:** WCAG 2.2 AA (`LSN-14`).
`Page`, `Loaded`, `AppLink` and `ErrorNotice` belong to each app, because they know its router and its errors; all else is in the kit.

What standards, research and the large design systems say on each topic: `docs/DESIGN-RESEARCH.md`. A new rule names its ground
there, or says that it is our own choice.

## 1. The look

The product looks like a well-made index of a book: names down the side, ruled lines, numbers in straight columns, and room around the text.

1. **Paper.** The page is the cream of paper (`page`), the navigation beside it a shade darker (`frame`). In the dark theme the page is the lighter
   one of the two as well.
2. **Lines, not cards.** Content stands on the page, divided by 1 px lines. No card grids, no box in a box, and no shadow on
   anything that does not float.
3. **Only exceptions have colour.** Published, approved and complete are plain text. Orange (`attn`): somebody has to do something. Red: failed,
   refused, or it destroys something. Each also has a word or a mark, never colour alone.
4. **The brand colour is for what to do and where one is:** the main button, the current place, the text that is being read, and links in
   and beside sentences. A link that stands after or between words is underlined as well: `inText` on `AppLink`, because the colour alone
   is too close to the text (WCAG 1.4.1). A link that stands alone is underlined under the mouse only.
5. **What opens a row of a list is its name, in the colour of text**, semibold, underlined under the mouse: `PersonName`, or the
   classes in `OPENS_ROW`. It is not in the brand colour, or a list of 114 Surahs is 114 coloured lines.
   A phone has no mouse: there such a row ends in an arrow, and all of it can be pressed. `DataTable` does it by itself for every
   row whose name is a link or a button; a list of another kind takes `row-arrow`. The arrow is our own choice.
6. **Not here:** gradients, large figures in tiles, icons in coloured circles, pills, coloured stripes at the side of boxes, ornaments,
   and pictures of mosques or of people. The text is what is beautiful.
7. **Green and gold, like the cover of a Mushaf** (the owner's choice, W10). By day dark green on cream paper; by night the page is the green, and
   what to press is gold. **The cover** (`cover`) is deep green with gold in both: it is for the bar at the top of the web app and for the player, and
   every part that stands in it takes its colours by itself. Never two covers beside each other, and none in the admin app.
8. **Gold is a line or a small mark** (`gold`): the edge of the cover, 2 px, and how far the player is. Never words on paper, where it is too pale to be read,
   never a large area, and never a state. Waiting is orange, far enough from gold, and always has its word or mark.
   A test computes the contrast of every pair of colours, by day, by night and on the cover.

## 2. The top of a page

`Page` does all of it, also through the box of `Loaded`, and a page sets no margin on its first part.

| | Phone | Desktop |
|---|---|---|
| From the bar at the top to the title, or to the way back above it | 24 | 32 |
| From the title to what follows | 24 | 24 |

A notice of the frame ("Confirm your email address") stands in the space above the title. It never comes over the player (`CMP-1`).

## 3. Font sizes

Seven sizes, each with its line height and weight in `tokens.css`. Tailwind's own do not exist here, and a size in pixels in a class is not
used. The Quran and its translation have sizes of their own (section 14).

| Class | Size / line | Weight | For |
|---|---|---|---|
| `text-title` | 26/32 | 600 | the title of the page, one on each (`Page` sets it), and the one figure a page is about |
| `text-figure` | 22/32 | 600 | a total among others |
| `text-heading` | 20/28 | 600 | the heading of a section (`Section` sets it), the title of a dialog, the outcome of an action, the large button |
| `text-body` | 16/24 | 400 | text and form fields. What every page has without a class. Fields never smaller: an iPhone zooms in on those |
| `text-table` | 15/22 | 400 | tables, from 768 px on also menus |
| `text-small` | 14/20 | 400 | labels, hints, heads of tables, second lines |
| `text-micro` | 13/18 | 500 | the bar of tabs on the phone, letters of weekdays. Nothing is smaller |

1. **Headings.** Page `text-title`, section `text-heading`. A heading inside a section, a box or an entry of a list has the size of
   the text and `font-semibold`. No level is left out, and none is chosen for its size.
2. **Weights** 400, 500 and 600. 600 is for headings, for the name of a row, and for what can be pressed.
3. **Second to the text** is what is smaller and in `ink-2`; not smaller alone.
4. Running text has `max-w-prose`, so that a line has about 65 characters.
5. Text that can hold a name has a line height of at least 1.4: Bangla, Persian and Arabic letters reach further up and down. The sizes above have
   it, and a line that is closer takes `leading-normal`. Figures in columns have the class `figures`.
6. **Typefaces.** Anek for Latin and Bangla, Vazirmatn for Persian and for Arabic names, Amiri Quran for the verses and nothing else. Chinese comes
   as a package of the web app, because it is large. All are served by us (`LOC-10`), and each loads only where its letters stand.

Ground: a base of 16 is larger than the 14 of most work software; it is our choice, for phones. The steps 16, 20 and the title are those of
Atlassian and Fluent, roughly.

## 4. Spacing

The space between things comes from one list. The lint rule `qp/spacing-steps` refuses other margins and gaps.

| Step | px | For |
|---|---|---|
| `1` | 4 | a label and its field, a line of explanation under a heading, the lines of one entry |
| `2` | 8 | a heading and what it is about (`Section` does it), buttons beside each other |
| `3` | 12 | a mark or an icon and its text, a list and the button under it |
| `4` | 16 | the fields of a form, paragraphs, columns in a phone's page |
| `6` | 24 | parts inside a section, fields beside each other, the title of the page and what follows |
| `8` | 32 | above every section, columns of a page |
| `12` | 48 | the end of a page |

1. **A heading stands nearer to what it is about than to what is above it:** 32 above, 8 below. Take `Section`. Its row is as high as a
   small button, so that headings with and without one stand alike. Where it does not fit, `mt-8` and `mt-2` by hand.
   Only a grey line of explanation comes nearer, 4.
2. What stands beside each other in a page ends on the same edge. Text is kept narrow by its own `max-w-prose`, not by the
   section around it.
3. In a grid a heading gets the rest: the gap counts too (`mt-4` with a gap of 16 is 32).
4. 2 and 6 px (`0.5`, `1.5`) are only for the inside of small parts, such as a mark beside a word.
5. A negative margin only takes back the padding or the gap of what it is in. Padding belongs to the part (button, list, field).

Ground: Atlassian has 0 to 8 inside small parts, 12 to 24 inside larger ones, 32 to 80 between parts of a page; Carbon and Fluent have
nearly the same steps. That it is 32 and 8 around our headings is our own choice.

## 5. Buttons

| Kind | For |
|---|---|
| `primary` | the one thing a view is about. At most one in a view, and none is fine too |
| `secondary` (without a word) | everything else that does something |
| `quiet` | what is second to a value or a list: change it, show more, clear, mark as read |
| `danger` | only the last step that destroys, in the question that asks again. The entry of a menu that leads there is red text |

| Size | Phone / desktop | For |
|---|---|---|
| normal | 48 / 40, like the fields | forms, the top of a page, a question on the page |
| `small` | 44 / 32 | beside the heading of a section, in rows, in tables |
| `large` | 56 | the one press a page is about: "Listen" |

1. **The end of a form is `FormActions`:** at the end of the line, the main button last; on the phone over the whole width, the main one on
   top. A form that changes a record has `SaveBar`. A button that belongs to one field ("Check") stands beside that field.
2. **A question on the page** ("Publish this reciter", "Reject") stands at the start of the line under what it is about, the main button first.
3. **The top of a page** gets its buttons from `actions` of `Page`, never by hand. On the phone the first stays in reach of the thumb,
   the others are in a menu.
4. **The words are a verb and what it is about**, the same in the button, the question and the message after it. Not "OK", "Yes", "Submit".
5. **An icon beside the words** only for playing, adding (plus), downloading, and in menus. An icon alone only for what `IconButton` names.
6. **Pressed:** one step further than under the mouse, at once (`pressed:` in `kit.css`). A phone has no mouse, so this is all it shows
   that a press arrived. While it works: `busy`, which keeps the width.
7. What somebody may not do is not shown as a button; where they would look for it, a sentence says who can.
8. What goes to another page is a link that may look like a button: `Button` with `href`, `AppLink` with `button`.
9. **Back to top:** a round button at the bottom, at the end of the line, once somebody is more than two screens down. `Page` puts it on
   lists and on pages of parts. A form has none: Save stands there. It makes way for that bar and for the one of a selection.
   One for a page, which stays there, is Nielsen Norman Group; they want it from four screens on and with its words beside the arrow, so two
   screens and the arrow alone are our own choice.
10. **The hand is on everything that can be pressed:** links, buttons, tick boxes, radio buttons, switches, entries of a menu, choices in a
    list, whole rows that open. All of the control has it, its box as well as its words. A field to type in has the text cursor, what is off
    has the arrow. It is set once in `kit.css`. So do SAP, Shopify and Carbon; Apple, Microsoft and Radix keep the hand for links.

Ground: that a press must be seen is from Nielsen Norman Group; one main button is what Carbon and Fluent say. On which side it stands
differs between them; the end of the line is our own choice, and so are the colours.

## 6. Lists and tables

| Take | For |
|---|---|
| `DataTable` | records with the same facts each, that somebody searches, compares or opens |
| `DefinitionList` | the facts of one record |
| a list with lines (`<li class="border-b border-line py-2.5">`) | a few entries that are read: what happened, what is missing. Entries of several paragraphs have 16 (`py-4`) |

1. **Height:** a row is 45, with two lines 64; 10 above and below, in lists too. At most two lines in a cell on the desktop: the fact, and
   under it in grey what belongs to it. There is no setting for tighter rows.
2. **Lines between the rows, no stripes and no boxes.** The names of the columns stay in sight. A table wider than its place scrolls by
   itself, and its first column stays.
3. **The first column is the name of the record**, half bold, in the colour of text. Never a code or an ID alone.
4. **A row that opens something** can be pressed anywhere, turns grey under the mouse, darkens while it is pressed, and ends in an arrow
   on the phone. `rowHref`, or a link or button as the name, does all of it. A row that opens nothing does nothing.
5. **Figures stand at the end of the line** (`align: "end"`) with the same number of decimals in a column; words and dates at the start. An
   empty cell stays empty.
6. **Colour only for what needs somebody:** a `Badge` for "Waiting" or "Rejected", grey text for the usual state.
7. **What can be done with one row** is in the menu at its end; with several, tick boxes and the bar that comes with them.
8. **Search and filters** are the `FilterBar` above the table, on one line where they fit; on the phone the filters are in a sheet.
9. **On the phone a row becomes lines:** the name, at most one fact at the end (`side`), the others under it (`line`). What nobody needs
   there is `hidden`, and stands on the page of the record.
10. **Nothing there** is an `EmptyState` with the first step; nothing found offers to clear the filters (`onClearFilters`). More rows come
    with a button, not by scrolling, and under the list stands how many there are.

Ground: lines, or a highlight under the mouse, to keep the eye in a row, and names of columns that stay are from Nielsen Norman Group;
that the first column is a readable name is Primer's. Carbon has rows from 24 to 64. The numbers 45, 64 and 10, and filters on one line,
are our own choice.

## 7. What opens

| Take | For |
|---|---|
| `Menu` | choosing one of several actions |
| `Popover` | a short text or a small choice that belongs to one word or button: a footnote, the sleep timer |
| `Confirm` | a question before something that is hard to undo. The button names the action, never "OK" |
| `Dialog` | a short form, up to about six fields, or a short text. `wide` (640 instead of 480) for two columns |
| `Sheet` | details, at the end of the line on the desktop and from below on the phone |
| `Sheet` with `beside` | the details of one row after another, while the list stays in use |
| a page of its own | everything longer: more than about six fields, or a form that grows while it is filled in |

1. **A page rather than a long box.** It has an address, room, and Back. Its heading names the record ("New reciter for ..."), its link above
   leads to where one was, and after saving a new record one is there again.
2. **A new record ends in Cancel and Save (`FormActions`), a changed one in the bar that comes with the first change (`SaveBar`).**
3. **Beside a list** the page stays bright, a press on another row shows that one in the same sheet, and the open row is marked
   (`openKey` of `DataTable`). Below 1024 the sheet covers the page as any other.
   What somebody needs meanwhile and the sheet would cover has the class `ends-before-sheet`.
4. **No box over a box.** Only a question may come over a form. What needs a second form is a page, or takes the place of what the box shows.
5. **Everything closes** with Escape, its cross and Back on the phone, and gives the focus back to what opened it. A press beside it closes
   it too, but not when something was typed, and not beside a list.
6. **What was typed is never lost without a question:** not by closing, by another row, or by another menu.
7. **The title and the buttons stay in sight** while the middle scrolls.
8. **Nothing opens by itself while something plays** (`LSN-1`, `CMP-1`), and what somebody opens never stops the sound.

Ground: that a box which locks the page is for short things, and that a panel should leave the list in use, is from Nielsen Norman Group.
Six fields, the widths, and the 1024 are our own choice.

## 8. Messages

| Take | For | Looks like |
|---|---|---|
| `Note` with `info` | good to know, nobody has to do anything: "The next Surah has another translator" | grey line and an "i" |
| `Note` with `attn` | somebody has to do or decide something, or something is missing: "2 Surahs have no reciter for French" | yellow line and a triangle |
| `Note` with `danger` | something failed, is refused, or cannot be undone | red box and a circle |
| `Note` with `success` | a result that stays on the page: "114 of 114 files were added" | green line and a tick |
| `ErrorState` | a page, a list or a part of it that did not load, with "Try again" | the same red box |
| `FormErrors`, `Field` | what is wrong in a form: the summary on top, and the reason under each field | the same red box, red text |
| `ErrorNotice` | a button did not work: small, right beside that button | small red text with an icon |
| `showToast` | it worked, and the page does not show it by itself | short message at the edge |
| `showWait` | it takes a while and the page goes on meanwhile: a file that is being made | the same, until it is done |
| `BulkResult` | several were done at once and some were refused | the red box, with each and its reason |
| `Banner` | what holds for the whole app: maintenance, no connection | stripe across the page: grey, yellow or red |

1. **Yellow means: do something.** Who only reads it and goes on gets a grey one. If all is yellow, nobody looks at yellow any more.
2. **Never by colour alone.** Each has its icon, and `Note` cannot be used without it. The rule `qp/no-bare-note` refuses a yellow, red
   or green line made by hand. A grey line without an icon only holds something together, such as the fields that belong to a choice.
3. **It stands beside what it is about,** and stays until that is solved. It has no cross to close it: what can be put away for good was
   not worth saying.
4. **An error is never a short message** that goes by itself, nor is anything else that somebody has to act on.
5. **Say what is so, then what to do,** with the link or button right there. Two sentences are enough. If only somebody else can do it, say who.
6. **Short messages** stay 5 seconds, a long one up to 12, and wait while the mouse or the keyboard is on them.
7. **Not two that say the same.** What the page shows already (a row that is gone, a new state) needs no message.
8. **"Saved" is a short message, never a green note.** Green is for a result that somebody reads: how many came in, what came out.
9. **One banner at a time,** the most urgent: red before yellow before grey. At most one button. Never one that asks for a donation (`CMP-1`).
10. **A short message with a button** ("Undo", "Open") comes with the first screen that needs it. The same button then stands on the page as
    well, because the message goes (WCAG 2.2.1).

Ground: an icon beside the colour is WCAG 1.4.1 and Atlassian; that errors do not go by themselves is Atlassian, Carbon and Nielsen Norman
Group; success sparingly is Primer. The line instead of a box for the first two, and the seconds above 5, are our own choice.

## 9. Forms

| Fields | Layout | Class |
|---|---|---|
| up to 6 | one column, 456 wide | `form-short` |
| 7 and more, on a page | two columns, 712 wide, read along the line | `form-long` |
| in a box | one column; a `wide` one may have two | `grid gap-4` |
| on the phone | always one column | of itself |

1. **What belongs together shares a line,** in a short form too: first and last Ayah, first and last day. In `form-long` a text of several
   lines, a list of choices, a heading and the buttons take the whole width by themselves. `md:col-start-1` begins a new line.
2. **In two columns every field fills its column,** so that the edges are even. **In one column a field is as wide as its answer:** 128 for a
   number and a time, 208 for a date (they know it themselves), and for a code that says `short`; names and choices fill it. On the phone all
   of them do.
3. **The label stands above the field.** What must be filled in has a red `*` (`required`); the others have no mark.
4. **Under the field:** first what is wrong, with its icon, then the hint. The hint stays when something is wrong.
5. **When it is told.** What was typed and cannot be right (a date, a number, an email address) as soon as the field is left; what is empty,
   and what depends on other fields, when the form is sent. It goes with the next change of the field. A form never comes back empty.
6. **A field for a number takes no letters;** what is pasted stays whole and is explained. It is not the browser's `type="number"`, which
   takes no Bangla or Persian digits and changes when the wheel of the mouse turns. The arrows up and down count by `step`: 1, unless the
   form says otherwise. With a `step` of 1 a fraction is told as wrong; `any` takes each number.
7. **From 7 fields on headings,** when it is about different things.
8. **The end** is `FormActions` or `SaveBar` (section 7), at the edge of the form, not of the page.
9. **A switch works at once,** without Save: it turns when it is pressed, with a small ring in its knob until the API agreed. It is not faded
   meanwhile. When it is refused it goes back, and the reason stands under it in red. Off is a hollow line with a knob, on is filled; faded is
   only what cannot be used. In a form with Save it is a tick box instead.
10. **A file is chosen with `FileInput`:** pressed, or dropped anywhere on the field. Its name and size stand in the field; a wrong kind or
    size is told at once and is not sent. What is uploaded when it is chosen shows a ring meanwhile, and the form waits for it.

**To choose from a list:**

| Take | For |
|---|---|
| `RadioGroup` | one of two, or of a few that differ in more than their name: each has room for a sentence |
| `Segmented` | one of two to four single words that belong to another control, such as Off, Passage, Range and All: a grey bar with a raised tile under the chosen one, as high as a field. Never in the brand colour: that is the main button |
| `Select` | one of a list. From 8 on it has a search by itself |
| `Combobox` | one of what the API searches (`onSearch`), or one that may be new (`onAdd`) |
| `ChooseSeveral` | several: tick boxes up to 7, `SelectSeveral` with a search from 8 on |

1. **The empty field says what to do:** "Choose a reciter", "Choose languages". Not "Select...", and nothing in a field that has a value.
2. **Typing searches at once,** and finds the text anywhere in the name. What was found is marked in it. In a list whose choices are all known
   Enter takes the first. Those chosen before stand first when the list opens, and nothing changes its place while it is open.
3. **Several:** the list stays open and the search stays, so that the next one is a press away. The field says one by its name and more as
   "3 selected"; a screen reader hears all names. Below the list: how many, and "Clear all".
4. **One cross:** it takes away what was typed, and only without that what is chosen. What must be filled in has none.
5. **While an answer is on its way** the last one stays, pale, and cannot be chosen.
6. **Leaving the field without choosing** puts back what was chosen.

Ground: two choices as radio buttons, and typing in a long list, are Carbon; those chosen first, and no change of place in an open list, are
Primer. None of them says from how many on: 8 is our own choice, and so is Enter for the first. That a switch works at once, and is a tick box
where there is a Save, is Nielsen Norman Group and Carbon; neither speaks of the time until it is saved, so the ring is our own choice.

Ground of the rest: the width by the answer, the label above, and one column for few fields are Nielsen Norman Group, Baymard and Carbon; the
`*` is Nielsen Norman Group; telling it on leaving is Carbon and Baymard (GOV.UK tells it only on sending). They want one column for long
forms too: two are the choice of the product owner, as such a form stays in sight as a whole, and so are the even edges in them.

## 10. Motion

It shows where something came from, and that a press arrived. It never decorates, and nobody waits for it.

| What | In | Out | Class |
|---|---|---|---|
| Colour under the mouse, the switch | 100 | 100 | `transition-colors`, by itself |
| The ring in a switch that is saved | turns until it is done | | by itself |
| Pressed | at once | | by itself |
| Menu, list to choose from, calendar, tooltip | 150 | 100 | `pop` |
| What opens in place (`<details>`) | 150 | at once | by itself |
| A box in the middle, a message at the edge | 200 | 150 | `fade`, `rise` |
| A sheet from the side, or from below on the phone | 250 | 200 | `side`, `up` |

1. **The times are in milliseconds and stand in `tokens.css`.** No screen has its own. One curve for all: fast at first, then slower.
2. **What opens in place is `<details>` with a `<summary>`.** The kit gives it the arrow that turns and the brand colour; a screen adds at most
   `text-small`.
3. **What does not move:** the way from page to page, lists that load, sort or get a new row, figures, and the words of a verse. No waves, bars
   or pictures that dance to the sound.
4. **"Reduce motion" on the device** ends all movement. What waits gets lighter and darker instead of turning: standing still, it would look as
   if the page hangs.
5. **Only `transform`, `opacity` and colours are animated.** Heights are not: everything below would be laid out again for each picture.
6. **More than this** is shown to the product owner first. How far each step of an import is, is said with a word and an icon of the set.

Ground: the shorter the more often it is seen, and faster out than in, are Nielsen Norman Group and Atlassian; the times lie between those of
Atlassian (50 to 150, 150, 250) and Carbon (70, 150, 240). The wheel with "reduce motion" is our own choice: no source speaks of it.

## 11. Charts

No screen has one yet; totals of a listener's own history (`PB-34`) may be the first. The part, and the library behind it, come into
`packages/ui` with that screen. Behind each rule stands its ground: **R** research, **G** the guide of a large organisation, **S** a
standard, **O** our own choice.

**Is it a chart at all?** One number is a number with a sentence beside it ("3 more days than in November"). What people look up is a table.

| Question | Chart | Ground |
|---|---|---|
| How did it change over time? | Lines | R, G |
| Which is more? | Bars. Lying for long names or many bars, standing for a few with short names | G |
| How is a whole divided? | Bars as well, longest first | R; that there is never a pie is O |

1. **Bars start at zero** (G). **Lines** do as well (O), unless small changes are what matters: then the line under the title says where it starts.
2. **Bars are sorted by size**, unless they have an order of their own, such as months or Surahs (G).
3. **Not:** pie, ring, gauge, 3D (R), two axes with different scales (G), stacked areas (R).
4. **At most four series** (G). One series is always the first colour. The colours, in this order (O; checked by calculation for colour
   blindness, and for 3 to 1 against the page):

   | | 1 | 2 | 3 | 4 |
   |---|---|---|---|---|
   | Light | `#0a7a59` | `#3b6fd1` | `#b0559c` | `#8a7420` |
   | Dark | `#3fae85` | `#5b8fe8` | `#d977b0` | `#a8913a` |

   A colour belongs to its series and stays when others are filtered away. Orange and red keep their meaning from section 1 and are never a series.
5. **Never by colour alone** (S, WCAG 1.4.1): each series has its name beside its line or above the chart, each bar its name and its figure.
6. **Words:** the title says what is measured, the line below it unit and period. Words are in the colours of text, never in that of a series.
   Lines across are `line`, few and thin; there is no frame.
7. **"Show as table" stands under every chart** (that there is a table or a description is G; this form is O).
8. **Under the mouse, the finger and the keyboard** a point says its exact figures. Nothing is told only there.
9. **Never a ranking** of reciters or translators, and no count of who is heard most (`listening.md`).

## 12. Start pages, and putting things in order

**The start page of the admin app** says what waits for somebody.

1. **What matters most stands at the top** (G): up to four figures (O) in one ruled row, each with its name and a link where something has to
   be done: reports, texts that wait for a check, permissions that run out. On the phone two in a row.
2. **Below it the lists**, two side by side, one below the other on the phone. Lines and space divide them, no cards (O, section 1).
3. **Loading and empty** are those of sections 6 and 8, for each part by itself: a slow one holds up nothing else.

**Putting things in order** (settled), such as the items of a playlist and its languages:

1. **With the mouse or the finger** (G): the row is taken by its handle and floats, its old place stays pale, and a line in the brand colour
   shows where it lands. This is the one place where a row has a shadow.
2. **Without dragging** (S, WCAG 2.5.7): "Move up" and "Move down" in the menu of each row, which work with the keyboard as well.
3. **After a move** the focus stays on the row, and a screen reader hears its name and its new place (G).
4. **What cannot move has no handle.** Arabic stays first (`PL-7`), and a sentence says so.

## 13. Arabic, Persian and other right-to-left text (settled)

1. **Two directions, not one.** The page runs as the language of the interface does (`dir` and `lang` on `<html>`, from `directionOf(locale)`).
   A verse runs from right to left on every page, and a translation as its own language does (`LOC-3`).
2. **Every piece of text in another language says so:** `lang` on it, and `dir` where the direction differs (S, WCAG 3.1.2). Screen readers
   choose their voice by it, and the kit its typeface.
3. **Start and end, not left and right:** `ms-`, `pe-`, `start-`, `text-start`, `border-s`. The rule `qp/logical-sides` refuses the others. In code
   that measures, `isMirrored(element)`.
4. **Mixed lines.** A name, a reference or a file name that may run the other way stands in `<bdi>`. So "2:255" and "Al-Fatihah" keep their order in a
   Persian sentence, and the line keeps its edge.
5. **What turns round:** arrows for back and next page, the arrow of a row, of `<summary>` and of a sub-menu, the side a sheet comes from, the
   knob of a switch, the bar of an upload, and in the player the seek bar and the volume (`localization.md`). **What does not:** previous, play and
   next, neither their signs nor their order, because they stand for the recording and not for the text (P): the three stand in an element with
   `dir="ltr"`. Nor clocks, ticks, and everything inside a number.
6. **Arabic letters are joined,** so there is never `letter-spacing`, never capitals, and never italics; what is stressed is semibold, and in a
   verse nothing is.
7. **Digits** follow the language of the interface wherever they are shown (`LOC-10`), in fields and calendars too: `createFormatters` for a count,
   `localDigits` for what is no single number, such as "2:255". Typing takes Latin, Persian and Bangla digits in every language.
8. **Names of Surahs** stand in Arabic, in transliteration, and with their meaning (`LOC-6`). The Arabic of a name is in the typeface of the
   interface and one step larger than the words beside it. Transliteration is plain, "Al-Fatihah", without marks: people type it into the search.

Ground: `dir` on the root and `<bdi>` are W3C; that Arabic reaches further up and down and needs more height is W3C (alreq); no letter-spacing, and
that play does not turn, is RTL Styling. One step larger, and plain transliteration, are our own choice.

## 14. The verse on the screen (settled)

The kit has the text as classes: `verse`, `meaning`, `added-words`. A screen adds no size and no colour to them.

| Class | Phone / desktop | For |
|---|---|---|
| `verse` | 28 / 34, line 2.5 | the Arabic, in Amiri Quran |
| `meaning` | 18 / 20, line 1.6, at most 65 characters | the translation |
| `added-words` | as the text around it, in `ink-2` | words the translator added |

1. **The order** is that of the voices: Arabic first, then each language in the order of the listener (`PB-24`). One below the other on the phone
   and on the desktop, since lines side by side are read across.
2. **Above the passage** stand the Surah and the Ayah ("Al-Baqarah 2:255"), also for joined ones ("2:26-27", with "The translator joined
   these Ayahs"). The number of an Ayah is never put into the Arabic text.
3. **The Arabic is shown as it came** (`CMP-6`): the whole text in one element, not cut into words, letters or colours, never justified and
   never cut off with dots. It never shows in a font of the device, which may lack a mark: it keeps its place until its own is there. Only when that
   will not come (it is refused, or 30 seconds have gone by) the text shows all the same: a listener without any text would lose more.
4. **Translated words that the translator added stay, with their brackets,** paler than the rest (`TRA-12`). The brackets say it, so it does not
   rest on the colour (S, WCAG 1.4.1).
5. **Footnotes** are small raised numbers, buttons with 24 by 24 px to press and a name ("Footnote 1"). They open a `Popover` with the words of the
   translator, not under the mouse. The sound goes on. They are never in the text itself.
6. **Names always in sight** (`CMP-7`, `PB-25`): the translator directly under the translation, the reciter or narrator beside the sound sign,
   both `text-small` and `ink-2`, never cut off, never only in a menu. Publisher, edition and version are one press away (`CMP-8`): the name opens them.
   The label "Translation of the meanings of the Quran" stands once in the view (`TRA-17`).
7. **What is being read** has the ground `brand-soft` and the sign of a speaker beside its name, not colour alone. The others keep their full
   contrast: people read ahead. The words themselves are not followed one by one.
8. **The next passage takes its place** without movement. In a page with the whole Surah the text follows the voice only until the listener scrolls;
   then a button "Back to the Ayah being read" stands there.
9. **A screen reader is not told of each passage:** it would talk over the recitation. The passage is a region with a name, and can be read at any time.
10. **Hiding the text** (`PB-26`), for all or for one language, takes away the text and leaves the names, the Surah and the Ayah.
11. **Size.** The listener chooses 100, 125, 150 or 200 %, kept on the device: `--reading-scale` on the root, which holds for Arabic and
    translation together. It comes on top of the size in the browser, and nothing is cut off at 200 % (S, WCAG 1.4.4).
12. **Sajdah** is one small neutral sign beside the number of the Ayah, a button that says what it is (`CMP-12`). **Bismillah** (`CMP-11`) is
    a line of its own without a number above Ayah 1 in Surahs 2 to 114 except 9. In Surah 1 it is Ayah 1 and has its number. Surah 9 has none.

Ground: brackets, footnotes and names are the PRD. The sizes, the line of 2.5 (the height of the font itself; with less, a pause mark touches
the line above), the highlight and the button back are our own choice.

## 15. The player (settled)

It is made of parts of the kit, and comes with the web app. Two forms, one state: what is played goes on when one becomes the other.

**The bar** stands at the bottom of every page as soon as something was chosen (`PB-23`), above the bar of tabs on the phone.

| | Phone | Desktop |
|---|---|---|
| Height | 64, and a thin line on top that shows how far it is | 80 |
| Says | Surah and Ayah; below it the language, and the reciter and translator | the same |
| Has | play or pause, next | previous, play or pause, next, seek bar, repeat, sleep timer, volume |

1. **It is a stripe over the whole width,** on the `cover` with a `gold` line on top. No shadow, no picture, no floating box.
2. **Names are never cut off to nothing** (`CMP-7`): on the phone they take a second line before they are shortened, and then the bar grows.
3. **All of it but its buttons opens the full player.** For the keyboard there is a button for it with a name.
4. **It covers nothing:** the page ends above it (`--tab-bar-height` counts it in), messages at the edge, `SaveBar` and "Back to top" stand above it.
5. **When nothing was chosen yet** there is no bar. It has no cross while something plays.

**The full player** comes from below and fills the page. It closes with its arrow, Escape and Back, and gives the focus back.

6. **From top to bottom:** Surah and Ayah, the passage (section 14), the seek bar, previous, play, next, and one line for repeat, sleep timer,
   languages and volumes, and the text. The passage scrolls, the controls stay.
7. **The one main button is play or pause,** 56 across, in the brand colour. All others are `IconButton`, 48 on the phone.
8. **Previous and next go by passage,** as on the locked screen (`PB-27`); the Surah is chosen from the list of items.
9. **The seek bar** is a slider with the time at its start and its end. Its text for screen readers is a time in words with the Ayah, "4 minutes, 3
   seconds, Ayah 12" (P, W3C). In Persian it begins at the right, like the rest of the page, and the arrow to the left goes forward. Arrows move one
   step (5 seconds, or one passage in the long seek), Page Up and Down more, Home and End to the ends. While it is dragged the place shows above the
   thumb, and the sound jumps when it is let go.
10. **The two ways to seek** (`PB-5`) are a `Segmented` beside the bar: "This Ayah" and "This Surah".
11. **Keyboard:** Space plays and stops while no field or button has the focus. No other single letters (S, WCAG 2.1.4).
12. **While it loads** the ring turns inside the button for playing, which stays a button for pausing. **When a file cannot be played** a `Note` with
    `danger` takes the place of the seek bar and says which Ayah and language, with "Try again" and "Skip" (`PB-31`). No short message, no box.
13. **What differs from what was asked** is a `Note` with `info` above the passage, for as long as it holds: that the passage was extended because
    the translator joined these Ayahs (`PB-20`), and that a reciter is no longer offered, with the language and the Surah it is about; the other
    languages play on (`PB-32`).
14. **The sleep timer** shows what is left as a word on its button. **Repeat** shows its state in words too, not by a coloured icon.
15. **Nothing else stands here:** no donation, no invitation to sign in, no recommendation (`CMP-1`, `LSN-1`).
16. **The locked screen** says Surah and Ayah as title, and language, translator and reciter as artist (`PB-27`).

Ground: the PRD says what is there. The slider is the example of W3C. Heights, order and the thin line are our own choice.

## 16. Surahs, Juz and reciters (settled)

1. **The 114 Surahs are one list** with lines, never cards: number, transliteration as the name, meaning below it in grey, the Arabic name at the
   end of the line. On a wide desktop two columns, read down and not across. All 114 are there at once: no pages, no "more".
2. **The number stands in front in a column of its own,** `figures` and `ink-2`, without a star or an ornament around it.
3. **The search above it** takes a name in Arabic, in transliteration or in the language of the interface, a number, and "2:255" (`LSN-10`), and what
   was found is marked. Juz is a second tab, not a second page of the navigation.
4. **What plays now** has the sign of a speaker in place of its number, `selected-row`, and `aria-current`.
5. **A row opens the Surah.** To play it is a button at the end of the row on the desktop, and on the phone on the page of the Surah.
6. **A reciter has two lines:** the name; below it the language, and for a translation the translator, the edition and the publisher (`LSN-7`). At the end how many Surahs
   there are ("114 Surahs", "38 of 114 Surahs"). Where the narrator is not known, it says "Narrator not named by publisher" (`SRC-7`).
7. **A sample** is a small button in the row that plays and stops. It pauses what is playing, and only one plays at a time.
8. **Order:** the default of the language first, then by name. Never by how many listen: no stars, no counts, no "popular" (`listening.md`).
9. **Who does not cover the Surah** is not in the list for that Surah. One line below says how many were left out, and why (`LSN-8`).
10. **No pictures of people.** A reciter is a name; there is no circle with letters either, which says nothing here. `Avatar` is for accounts.
11. **What the owner of a playlist has to fill** is a table of Surahs and languages; an empty cell is orange with "Choose a reciter" (`PL-12`).

Ground: the names and the search are the PRD; the first column as a name a person can read is Primer and Nielsen Norman Group. Two columns, and
the sign in place of the number, are our own choice.
