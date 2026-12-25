import { fireEvent, screen } from "@testing-library/react";

/** Picks a place in the "Location" list, as a person does: open it, then click the place. */
export async function choosePlace(place: string, label = "Location") {
  // cmdk scrolls the active option into view; jsdom has no layout.
  Element.prototype.scrollIntoView ??= () => {};
  fireEvent.click(await screen.findByRole("combobox", { name: label }));
  fireEvent.click(
    await screen.findByRole("option", {
      // A place that took in former provinces names them after its own name.
      name: (name) =>
        name === place || /^\s*includes /.test(name.replace(place, "")),
    }),
  );
}
