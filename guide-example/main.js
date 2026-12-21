import { defineComponent } from "@streamcontrol/component-sdk";

// The length of the transition in style.css.
const FADE_MS = 300;

const card = document.getElementById("card");
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

defineComponent(
  {
    async greet({ viewer }, ctx) {
      // One card at a time: the next viewer waits for this one.
      await ctx.queue(async () => {
        // textContent, not innerHTML: a viewer chose this name.
        card.textContent = ctx.fields.text.replaceAll("{viewer}", () => viewer);
        card.classList.add("visible");
        await wait(ctx.fields.seconds * 1000);
        card.classList.remove("visible");
        await wait(FADE_MS);
      });
    },
  },
  {
    // At the start and whenever the streamer changes a setting or the size.
    onChange(ctx) {
      card.style.color = ctx.fields.color;
      card.style.background = ctx.fields.background;
      card.style.fontSize = `${Math.round(ctx.size.height / 4)}px`;
    },
  },
);
