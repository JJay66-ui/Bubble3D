# Shapr3D match checklist (sharper-3d branch)

Goal: each tool works like Shapr3D's (90–100%). Source so far: Shapr3D's official manual
(support.shapr3d.com). To do: check each one against the real app on the PC.

Legend: [x] done · [~] partly · [ ] not yet

## Feel
- [x] Camera glides (orbit, pan, zoom, view-cube jumps ease in)
- [x] Flick to keep spinning
- [x] Less stutter on big models (shape boxes remembered)
- [x] Hover highlight of faces in Select and Extrude (edges light up in Fillet/Chamfer)

## Sketching
- [x] Sketch on any flat face (blue highlight under cursor)
- [x] Front and side planes shown while drawing (floor wins when looking down; planes win from low views)
- [x] Sketch on tilted faces (Square and Circle), then Extrude them
- [x] Snap to endpoints, midpoints, centers, corners, origin
- [x] Dashed line-up guides
- [x] Type a size right after drawing; Tab = next side, Enter = done
- [x] Constraints: horizontal, vertical, parallel, perpendicular, tangent, concentric, equal, symmetry (blue = locked, stay true when moved)
- [x] Constraints: coincident, midpoint
- [~] Auto-constraints while drawing (snapping + line-up guides do this; no saved rule yet)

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
