import { describe, expect, it } from "vitest";
import {
  MEDIA_SCHEME,
  normalizeCanvasContent,
  normalizeMediaUrl,
  signCanvasContent,
  storagePathFromUrl,
} from "./canvas";

const BUCKET = "project-files";

describe("storagePathFromUrl", () => {
  it("extracts the path from a scheme reference", () => {
    expect(storagePathFromUrl(`${MEDIA_SCHEME}${BUCKET}/projects/c1/a.png`, BUCKET)).toBe(
      "projects/c1/a.png",
    );
  });

  it("rejects foreign schemes, foreign buckets and traversal", () => {
    expect(storagePathFromUrl("https://example.com/a.png", BUCKET)).toBeNull();
    expect(storagePathFromUrl(`${MEDIA_SCHEME}other-bucket/a.png`, BUCKET)).toBeNull();
    expect(storagePathFromUrl(`${MEDIA_SCHEME}${BUCKET}/../a.png`, BUCKET)).toBeNull();
  });
});

describe("normalizeMediaUrl", () => {
  it("folds a signed read URL back to the scheme", () => {
    expect(
      normalizeMediaUrl(
        "https://sb.example.com/object/sign/project-files/projects/c1/a.png?token=abc",
        BUCKET,
      ),
    ).toBe(`${MEDIA_SCHEME}${BUCKET}/projects/c1/a.png`);
  });

  it("leaves external and data URLs untouched", () => {
    expect(normalizeMediaUrl("https://example.com/a.png", BUCKET)).toBe("https://example.com/a.png");
    expect(normalizeMediaUrl("data:image/png;base64,xxx", BUCKET)).toBe("data:image/png;base64,xxx");
  });
});

describe("signCanvasContent", () => {
  it("signs media blocks at any depth and keeps non-media URLs", () => {
    const doc = {
      blocks: [
        {
          type: "image",
          props: { url: `${MEDIA_SCHEME}${BUCKET}/projects/c1/a.png` },
        },
        {
          type: "paragraph",
          props: { url: "https://example.com/link" },
        },
        {
          type: "table",
          content: {
            rows: [{ type: "image", props: { url: `${MEDIA_SCHEME}${BUCKET}/projects/c1/b.png` } }],
          },
        },
      ],
    };
    const signed = signCanvasContent(doc, (path) => `https://signed/${path}`, BUCKET);
    const blocks = (signed as typeof doc).blocks;
    expect(blocks[0]).toMatchObject({ props: { url: "https://signed/projects/c1/a.png" } });
    expect(blocks[1]).toMatchObject({ props: { url: "https://example.com/link" } });
    expect(blocks[2]).toMatchObject({
      content: { rows: [{ props: { url: "https://signed/projects/c1/b.png" } }] },
    });
  });

  it("keeps the original reference when signing fails", () => {
    const doc = [{ type: "image", props: { url: `${MEDIA_SCHEME}${BUCKET}/gone.png` } }];
    expect(signCanvasContent(doc, () => null, BUCKET)).toEqual(doc);
  });

  it("round-trips through normalize", () => {
    const signed = "https://sb.example.com/object/sign/project-files/projects/c1/a.png?token=x";
    const normalized = normalizeCanvasContent([{ type: "image", props: { url: signed } }], BUCKET);
    const resigned = signCanvasContent(normalized, (path) => `https://signed/${path}`, BUCKET);
    expect(resigned).toEqual([{ type: "image", props: { url: "https://signed/projects/c1/a.png" } }]);
  });
});
