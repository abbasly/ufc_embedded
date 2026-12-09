// Hover is for a mouse. A finger has no hover: a tap fires "enter", then "leave" as the finger
// lifts, then "click", so a hover effect would flash on, off and on again, and on an iPhone a
// change made on "enter" can even swallow the tap. Hover handlers check this and leave touch
// (and pen) to the click.

export const isMouse = (e: { pointerType: string }) => e.pointerType === "mouse";
