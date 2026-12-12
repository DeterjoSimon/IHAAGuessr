# Campus sketch – structural analysis (round 1)

Source: [`sketch.jpg`](sketch.jpg) (1126 × 2000 px photo of the hand drawing).

## Coordinate system

The clean map (`assets/campus.svg`) is traced **in the photo's own pixel coordinates**:
`x` grows to the right, `y` grows downwards, and the SVG `viewBox` is `50 225 1076 1155`
(the part of the photo that contains the drawing). A pin at (x, y) in the game is the same
point as pixel (x, y) in `sketch.jpg`. The 9 answer pins were registered from the marked-up
photo [`sketch-pins.jpg`](sketch-pins.jpg) with a perspective fit over 30 shared landmarks
(mean error ~3 map units).

Orientation is kept exactly as in the photo (the road along the bottom, Køkken bottom-right,
Multisalen top-left). Only the text is turned upright.

## Zones at a glance

| Zone | Where (photo px) | Notes |
|---|---|---|
| Main road | bottom, from (40, 1240) to (1126, 1143) | Two edges + dashed centre line, runs left → right with a slight upward slope |
| Side road (cul-de-sac) | bottom-left, x ≈ 175–280, y ≈ 775–1225 | Dashed centre line, rounded dead end at the top, joins the main road |
| East path | right edge, x ≈ 968–1072 | Two parallel lines without dashes; drawn as a path/road (not named) |
| West complex | x ≈ 72–539, y ≈ 286–1207 | Multisalen, Musik, changing room, WC/Vaske/Lokale, dorm wings D, C, B, A |
| East complex | x ≈ 640–978, y ≈ 437–1156 | FO, annex (WC, Crea), E-strip (E5 … Stuen), kitchen hall, Køkken |
| Open ground | everything between the two complexes | Courtyard / grass |

## East complex (bottom-right → up)

| Room | Polygon (approx.) | Notes |
|---|---|---|
| **Køkken** | (640,979) (728,961) (746,1147) (662,1156) | Bottom-right, touches the road |
| **Kitchen hall** (dining hall) | (734,1039) (899,1020) (937,1020) (940,1124) (746,1148) | Rows of small squares = tables. A thin line splits it into an upper and a lower part |
| Stairs (kitchen hall, west) | ≈ (737–781, 1073–1114) | Striped cube next to Køkken |
| Stairs (kitchen hall, east) | ≈ (930–948, 1067–1102) | Small striped symbol at the foot of Stuen |
| **Stuen** | (928,973) (973,973) (978,1123) (940,1124) | Furthest right, bottom of the E-strip |
| **REC** (reception) | (921,879) (969,879) (973,973) (928,973) | |
| **E1** | (916,808) (967,808) (969,879) (921,879) | |
| **E2** | (911,738) (964,738) (967,808) (916,808) | |
| **E3** | (903,637) (961,637) (964,738) (911,738) | |
| **Staircase** | (890,580) (958,580) (960,637) (900,637) | Stair symbol, outside door on its east wall (triangle mark) |
| **Crea** (not labelled) | (818,578) (893,578) (895,630) (818,634) | *Assumption:* the unlabelled room west of the staircase, between E5 and E3 |
| **E5** | (888,492) (955,492) (958,580) (890,580) | Door cross where E5, WC, Crea and the staircase meet |
| **WC** | (855,494) (888,494) (890,578) (855,578) | Narrow corridor on its west side |
| Annex small rooms | (816–888, 437–492) | Three small unlabelled rooms above WC |
| **FO** | (700,445) (815,443) (815,636) (705,640) | Large hall |
| E-corridor | between (869,632)→(899,1020) and the E-rooms | Runs along the west side of E3…Stuen and opens into the kitchen hall |

## West complex

All **diagonally striped rectangles are dorm rooms** (the map shows the upper floor).
The dorm building is one long wing along a slanted west wall (352,300) → (392,640) → (420,920),
with its corridor on the west side and rooms on the east side.

### D – bottom wing (y ≈ 946–1207)
- Corridor in the middle (dashed centre line), rooms on both sides.
- West rooms (343–435): split at y ≈ 1030 and y ≈ 1092; each part has a small **X** in the sketch
  (meaning unknown – not drawn on the clean map).
- East rooms (457–539).

### Small horizontal hallway (y ≈ 905–951)
Crosses the whole building from x ≈ 336 to 507 and separates **D** (below) from **C** (above).
Open at both ends.

### C – middle wing (y ≈ 640–920)
- Corridor x ≈ 392–465, rooms x ≈ 432–507 (east side).
- West of the corridor, outside the long wall, from top to bottom: **WC** (345–390, 637–704),
  **Vaskerum** (343–391, 704–800), **Lokale** (327–400, 800–905).
- A narrow passage runs west of WC and Vaskerum (x ≈ 320–345).

### Crossing hallway (y ≈ 607–640)
C leads north into a short hallway (x ≈ 392–480). A door in the west wall (≈ 365–392, 612–635)
opens to a vestibule that leads to **Multisalen** (and on to Musik).

### Multisalen, Musik and changing room (top-left)
- **Multisalen**: (72,410) → (290,418) → (290,297) → (352,300) → (387,597) → (318,597) → (300,611) → (82,613).
  The part east of x ≈ 300 is an extension of the hall (a short internal wall at 303–318, 515–597).
- **Musik**: (82–185, 612–714), directly below Multisalen, reached from Multisalen.
- **Changing room** (the striped box in this area): (183–320, 634–710).
- A short passage (183–318, 612–634) runs between Multisalen and the changing room.

### B – L-shaped dorm (y ≈ 297–607)
- Vertical leg: corridor x ≈ 352–412, rooms (412,425)–(478,607).
- Horizontal leg: corridor along the top (y ≈ 297–333), rooms (505–649, 333–361).
- **Te-stuen** sits in the corner of the L: (405,330) (505,333) (505,364) (450,365) (452,422) (410,422),
  door from the top corridor at ≈ (437, 340).

### Small hallway between B and A
(649–686, 292–361).

### A – top-right wing (y ≈ 286–357)
Corridor along the top (y ≈ 288–318), rooms below it (686–962, 318–357). Ends at x ≈ 965 next to the east path.

## Doors marked in the sketch
1. Te-stuen, from the B corridor ≈ (437, 340)
2. West wall of the crossing hallway ≈ (378, 622) → Multisalen vestibule
3. Junction E5 / WC / Crea / staircase ≈ (893, 583)
4. Outside door on the east wall of the staircase ≈ (960, 597)

## Open questions / assumptions
- **Crea** is assumed to be the unlabelled room west of the staircase.
- The double line on the far right is drawn as an unnamed path.
- The small **X** marks in D's west rooms are not drawn (meaning unknown).
- Room dividers inside the striped dorm blocks are not drawn unless clearly visible in the sketch.
