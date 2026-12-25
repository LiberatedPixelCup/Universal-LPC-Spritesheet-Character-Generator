import { expect } from "chai";
import { afterEach, describe, it } from "mocha-globals";
import {
  applySvgColorPatches,
  resolveSvgColorVariant,
} from "../../sources/canvas/svg-color-variants.ts";
import {
  loadImage,
  resetImageLoadCache,
} from "../../sources/canvas/load-image.ts";

describe("canvas/svg-color-variants.ts", function () {
  afterEach(() => {
    resetImageLoadCache();
  });

  it("replaces only the recorded SVG color locations", () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg"><g><path fill="#123456"/><path style="fill: #123456; stroke: #ffffff"/></g><style>.x { fill-opacity: 0.5; fill: #123456; }</style></svg>`;
    const locations = [
      "/svg[1]/g[1]/path[1]/@fill",
      "/svg[1]/g[1]/path[2]/@style/declaration[0]",
      "/svg[1]/g[1]/path[2]/@style/declaration[1]",
      "/svg[1]/style[1]/css[0]",
    ];

    const result = applySvgColorPatches(svg, locations, [
      [0, "#abcdef"],
      [1, "#fedcba"],
      [3, "#010203"],
    ]);

    expect(result).to.include('fill="#abcdef"');
    expect(result).to.include("fill: #fedcba");
    expect(result).to.include("stroke: #ffffff");
    expect(result).to.include("fill-opacity: 0.5");
    expect(result).to.include("fill: #010203");
  });

  it("rejects color patches that do not match the retained SVG", () => {
    let errorMessage = "";
    try {
      applySvgColorPatches("<svg/>", ["/svg[1]/@fill"], [[0, "#abcdef"]]);
    } catch (error) {
      if (error instanceof Error) errorMessage = error.message;
    }
    expect(errorMessage).to.include(
      "SVG color patches did not match source locations",
    );
  });

  it("loads a color variant through its mapped source file", async () => {
    const path = "/spritesheets/eyes/human/adult/anger/hurt/brown.svg";
    const resolved = await resolveSvgColorVariant(path);
    expect(resolved?.kind).to.equal("svg");
    const image = await loadImage(path);
    expect(image).to.be.instanceOf(Image);
    expect(image.src).to.match(/^blob:/);
  });
});
