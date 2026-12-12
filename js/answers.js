// =====================================================================
//  Answer key – where each picture was really taken.
//  Coordinates are map units = pixel coordinates in docs/sketch.jpg.
//  null = not set yet. `label` is optional and is shown in the results.
//
//  Registered from the pinned sketch (docs/sketch-pins.jpg): the arrow
//  tips were mapped onto the map with a perspective fit over 30 landmarks
//  (mean error ~3 map units; one room is ~55 units wide).
//
//  The admin page can override this file (Answer key → Edit on map);
//  that override is stored in the database and wins over this file.
//  Players never load this file: the key is sent to them on "Reveal".
// =====================================================================
export const ANSWERS = {
  p1: { x: 879.1, y: 500.6, label: 'WC by FO' },
  p2: { x: 942.3, y: 534.3, label: 'E5' },
  p3: { x: 627.5, y: 351.3, label: 'B dorm (top wing)' },
  p4: { x: 902.5, y: 1048.7, label: 'Kitchen hall' },
  p5: { x: 453.0, y: 567.4, label: 'B dorm' },
  p6: { x: 960.6, y: 918.7, label: 'REC' },
  p7: { x: 440.1, y: 359.0, label: 'Te-stuen' },
  p8: { x: 455.2, y: 934.0, label: 'Hallway between C and D' },
  p9: { x: 807.5, y: 602.9, label: 'FO' },
};
