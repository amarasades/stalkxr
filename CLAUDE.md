# stalkxr

## Law: every window, panel and button is measured before anyone sees it

The owner should never have to find a crooked corner. Looking at a screenshot
is not a check; these are measured on the page as it is drawn, at every level
(icon in button, button in window, window on screen), in every state that
changed (empty, filled, hovered, selected, the next step).

1. **Corners share a centre.** A rounded thing in the corner of a rounded
   thing: outer radius = inner radius + the gap between them, and the gap is
   the same on both sides. A 28 px pill (radius 14) that sits 12 px in needs
   a 26 px corner around it.
2. **The top row is full, its corners too.** Title in the left corner, close X
   (or the main action) in the right one, on one middle line. The title's first
   letter keeps the same distance to the curve as the buttons do in theirs
   (12 px from a 26 px corner: 16 px from the top and the side). Nearer is
   crowded, further is an empty corner.
3. **Content goes to the edges; spare room goes to the bottom.** Small, equal
   margins outside (12 px in panels and windows). Never an empty top or right
   side with everything packed below: small print sits at the bottom, beside
   the buttons.
4. **One left edge for text.** Title, help and labels start on the same line;
   words in a box start further in, inside the box. Nothing starts 1 to 3 px
   off its neighbour.
5. **Centred means centred.** Text and icons in a button, tab or pill: equal
   left and right, equal above and below, counted from the letters.
6. **Nothing hangs out, nothing wraps alone.** No text, icon or badge past an
   edge; no label on two lines beside neighbours on one.
7. **Run the check, then look.** `node tools/ui-measure.mjs <url> --click "<selector>"
   --root "<selector>" --shot out.png` measures 1, 2, 4, 5 and 6 and must say
   "0 to fix". Then open the screenshot, zoomed in on all four corners, for 3
   and for what a number can't see. Say in the hand-over what was run and
   what it said. If the interface isn't a web page, measure the same things
   another way and say how.
