/** Tokens only: colours, fonts and radii come from the Sigmere preset. */
module.exports = {
  presets: [require("@hntn/sigmere-brand/tokens/tailwind.preset.js")],
  content: ["./src/**/*.{ts,tsx}", "../../packages/sigmere-ui/src/**/*.{ts,tsx}"],
  theme: { extend: {} },
  plugins: [],
};
