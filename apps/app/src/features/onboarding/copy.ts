// Onboarding's words, from the copy table in
// .design/auth-onboarding/prototypes/round-4.html (rows O1 and "O1 photo").
// Lines marked "agent's choice" are not in the table.

export const YOU_COPY = {
  title: "What should we call you?",
  description: "Your teammates see this on tasks, comments and messages.",
  continue: "Continue",
  /** Agent's choice: the name field's accessible name and placeholder. */
  nameLabel: "Your name",
  /** Agent's choice: the photo button's accessible name (the prototype's tooltip). */
  addPhoto: "Add a photo",
  /** Agent's choice: the set photo's accessible name. */
  yourPhoto: "Your photo",
  cropTitle: "Position your photo",
  cropDescription: "Drag to move it. Zoom with the slider.",
  /** Agent's choice: the crop area's and slider's accessible names. */
  cropArea: "Photo position. Move it with the arrow keys.",
  zoom: "Zoom",
  cancel: "Cancel",
  usePhoto: "Use photo",
  changePhoto: "Change photo",
  removePhoto: "Remove photo",
  notAPhoto: "That file isn't a photo. Use a JPG, PNG or HEIC up to 10 MB.",
  /** From the spec's edge cases: the upload failed, the name is saved, onboarding goes on. */
  photoNotUploaded: "Your photo didn't upload. Add it in Settings.",
  /** Agent's choice: the name didn't save, so O1 stays. */
  nameNotSaved: "We couldn't save your name. Try again.",
} as const;

/** Agent's choice: the step bar's words for screen readers. */
export function stepLabel(step: number, count: number): string {
  return `Step ${step} of ${count}`;
}
