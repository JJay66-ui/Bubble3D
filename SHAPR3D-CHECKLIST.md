# Shapr3D match checklist (sharper-3d branch)

Goal: each tool works like Shapr3D's (90–100%). Source so far: Shapr3D's official manual
(support.shapr3d.com). To do: check each one against the real app on the PC.

Legend: [x] done · [~] partly · [ ] not yet

## Feel
- [x] Camera glides (orbit, pan, zoom, view-cube jumps ease in)
- [x] Flick to keep spinning
- [x] Less stutter on big models (shape boxes remembered)
- [x] Hover highlight of faces in Select and Extrude (edges light up in Fillet/Chamfer)

## iPad + Apple Pencil (main way Jay uses it)
- [x] Pencil mode turns on the first time the Pencil touches: Pencil draws/picks, fingers move the view
- [x] One finger spins, two fingers pinch-zoom and pan, two-finger tap = undo
- [x] In Select a finger tap still picks (like Shapr3D)
- [x] Bigger touch targets on the cards for iPad
- [x] Number keypad pops up on iPad instead of the iPad keyboard

## Sketching
- [x] Sketch on any flat face (blue highlight under cursor)
- [x] Front and side planes shown while drawing (floor wins when looking down; planes win from low views)
- [x] Sketch on tilted faces: Square, Circle, and Line (tap corners, tap the first to close), then Extrude them
- [x] Snap to endpoints, midpoints, centers, corners, origin
- [x] Dashed line-up guides
- [x] Type a size right after drawing; Tab = next side, Enter = done
- [x] Constraints: horizontal, vertical, parallel, perpendicular, tangent, concentric, equal, symmetry (blue = locked, stay true when moved)
- [x] Constraints: coincident, midpoint
- [x] Auto rules while drawing: a line drawn level or upright gets Horizontal / Vertical by itself (blue)

## Extrude (Tools > Extrude)
- [x] Works on sketch profiles and flat faces
- [x] Arrow follows the cursor; type a distance
- [x] Auto result: Union out, Subtract in, New body on its own
- [x] Live colored preview + result badge
- [x] Enter / tap empty space finishes, Esc cancels
- [x] Coplanar faces merge after (clean single faces)
- [x] Symmetric ("Both sides" button)
- [x] Extent: Through All (button)
- [x] Extent: To Object (tap the face to reach)
- [x] Extrude options sit in a bar at the bottom so they never cover the model
- [x] Start: Offset (start offset box)
- [x] Start: From a face or plane ("Start from" button)
- [x] Draft angle (degrees box)
- [x] Pick several profiles at once (Shift-tap more sketches)
- [x] Change result by hand: tap the badge (Union / Subtract / Intersect / New body)

## Fillet and Chamfer (Tools > Fillet / Chamfer)
- [x] Hover lights the edge; tap edges to pick, tap again to drop
- [x] Arrow on the edge: drag or type the size
- [x] Live preview, "too big" warning
- [x] Follows smooth (tangent) edge chains like Shapr3D
- [x] Works on any edge of any solid (real engine)
- [x] Chamfer: two-distance type (2nd box)
- [x] Variable radius fillet (End box)

## Geometry
- [x] Extrude / fillet / chamfer results are exact solids (OpenCascade)
- [x] Union / Subtract / Intersect give exact solids with merged faces
- [x] Subtract uses up the cutter by default (Shapr3D default); "Keep the cutter" option
- [x] Revolve, Sweep, Loft, Shell, Mirror, Pattern results are now exact solids too
- [x] Revolve: pick profile, pick axis, live see-through preview, type angle, Both sides, Enter/Done
- [x] Loft: tap sections in order, preview updates live, Enter/Done
- [x] Sweep: pick profile then path, preview, Enter/Done
- [x] Revolve / Loft / Sweep: auto Union with bodies they touch; badge to switch New body / Union / Subtract
- [x] Revolve angle slider (drag) + typing

## Next up
3. Shell, Mirror, Pattern
4. Constraints in sketches
5. Cloud save (later)

## Notes from the real Shapr3D app (checked on Jay's PC, Dec 15)
- Tools menu: Offset Face, Fillet (F), Chamfer, Extrude (E), Shell (H), Loft, Union (Ctrl+U), Subtract (Ctrl+B),
  Intersect (Ctrl+I), Split Body, Revolve (V), Sweep (W), Fill, Replace Face, Project as Edge, Wrap & Emboss,
  Thread, Bridge Curve, Intersection Curve
- Sketch menu: Line (L), Arc (A, 3 points), Spline (I), Point, Rectangle (R, diagonal), Circle (C, center), Ellipse,
  Polygon (G), Slot, Project (P), Offset Edge (O), Extend, Fillet, Text, Move/Rotate (M), Scale (S),
  Pattern Linear/Circular, Rotate Around Axis, Mirror, Trim (T), Delete, Construction toggle
- Construct: Plane, Axis. Transform: Move/Rotate (M), Scale (S), Translate (N), Pattern, Rotate Around Axis, Align, Mirror
- Rectangle is click-click (two corners), Enter finishes; hint banner at the top; "Normal to Sketch" button
- In a sketch, a Constraint panel shows on the right: Parallel (Shift+A), Perpendicular (Shift+P), Tangent (Shift+T),
  Coincident (Shift+N), Midpoint (Shift+M), Concentric (Shift+C), Horizontal/Vertical (Shift+V), Equal (Shift+E),
  Symmetry (Shift+S), Disconnect, Lock (Shift+L), Make Construction
- Extrude: dashed line with a distance pill, a draft-angle handle with a degrees pill; preview is the real solid
- Number entry opens a keypad with units (mr, cm, m, de) and math (fx, brackets, + - x /)
- Extrude card: Profile (Edit...), Sides (One-Sided / Symmetric), Extent (Distance / To Object / Through All),
  Distance stepper, Draft Angle stepper, Start (From Profile / Offset), Result (New Body / Union / Subtract / Intersect)
- [x] Bubble3D Extrude now uses the same card layout and solid preview
- [x] Sketch rule shortcuts: Shift+A/P/T/N/M/C/V/E/S, shown on the buttons
- [x] Sketch rules panel docked on the right like Shapr3D
- [x] Shapr3D single-key tool shortcuts (L A I R C G T E F H V W M S, Ctrl+U/B/I)
- [x] Click-click drawing for Rectangle, Circle, Line (tap, move, tap); dragging still works
- [x] Number keypad (iPad) with + − × ÷, brackets and units; math also works when typing on a keyboard (e.g. 20+5, 2cm, 1in)
- [x] Slot (center to center, then width) on the plate or any flat face
- [x] Already in Bubble3D: Split Body, Offset Face, Fill, Match (Replace) Face, Emboss, Thread, Polygon, Text
- [ ] Bridge Curve, Intersection Curve
