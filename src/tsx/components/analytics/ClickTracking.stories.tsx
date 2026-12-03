import type { Meta, StoryObj } from "@storybook/react";
import { expect, within } from "@storybook/test";
import { clickParams } from "../../../lib/analytics/events";

/**
 * What a click reports to analytics (`click_element`), checked on real
 * elements in the browser: the nearest control's type and label, links by
 * path, and nothing for plain text, typed values or opted-out areas.
 */
function ClickTrackingSample() {
  return (
    <div>
      <button type="button">
        <span data-testid="inner">  Salvar{"\n"}  caderninho </span>
      </button>
      <a href="/montar?pesquisar#x" aria-label="Pesquisar músicas">
        →
      </a>
      <a href="https://instagram.com/x?token=1">Instagram</a>
      <label>
        Capa <input data-testid="checkbox" type="checkbox" />
      </label>
      <input data-testid="text" type="text" defaultValue="segredo" aria-label="Busca" />
      <button type="button" data-analytics-label="Conta">
        <span data-testid="name">Maria Silva</span>
      </button>
      <p data-testid="plain">Texto</p>
      <div data-analytics-ignore>
        <button type="button">Aceitar</button>
      </div>
      <button type="button" data-testid="icon">
        <svg width="8" height="8" aria-hidden="true" />
      </button>
    </div>
  );
}

const meta = {
  title: "Components/ClickTracking",
  component: ClickTrackingSample,
} satisfies Meta<typeof ClickTrackingSample>;
export default meta;
type Story = StoryObj<typeof ClickTrackingSample>;

const location = { origin: window.location.origin, pathname: "/montar" };

export const Reported: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(clickParams(canvas.getByTestId("inner"), location)).toEqual({
      element_type: "button",
      element_label: "Salvar caderninho",
      page_path: "/montar",
      page_route: "/montar",
    });
    await expect(
      clickParams(canvas.getByRole("link", { name: "Pesquisar músicas" }), location),
    ).toMatchObject({ element_type: "link", element_label: "Pesquisar músicas", link_url: "/montar" });
    await expect(
      clickParams(canvas.getByRole("link", { name: "Instagram" }), location)?.link_url,
    ).toBe("https://instagram.com/x");
    await expect(clickParams(canvas.getByTestId("checkbox"), location)).toMatchObject({
      element_type: "checkbox",
      element_label: "Capa",
    });
    await expect(clickParams(canvas.getByTestId("name"), location)?.element_label).toBe("Conta");
    await expect(clickParams(canvas.getByTestId("icon"), location)?.element_label).toBe(
      "(sem rótulo)",
    );
  },
};

export const NotReported: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(clickParams(canvas.getByTestId("plain"), location)).toBeNull();
    await expect(clickParams(canvas.getByTestId("text"), location)).toBeNull();
    await expect(
      clickParams(canvas.getByRole("button", { name: "Aceitar" }), location),
    ).toBeNull();
  },
};
