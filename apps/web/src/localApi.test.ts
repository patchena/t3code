import { expect, it, vi } from "vite-plus/test";

import { createLocalApi, isContextMenuOpen } from "./localApi";

it("counts a native context menu as open until it settles", async () => {
  const menu = Promise.withResolvers<string | null>();
  vi.stubGlobal("window", {
    desktopBridge: { getClientPlatform: () => "linux", showContextMenu: () => menu.promise },
  });
  try {
    const shown = createLocalApi().contextMenu.show([{ id: "rename", label: "Rename" }]);
    expect(isContextMenuOpen()).toBe(true);
    menu.resolve(null);
    await shown;
    expect(isContextMenuOpen()).toBe(false);
  } finally {
    vi.unstubAllGlobals();
  }
});
