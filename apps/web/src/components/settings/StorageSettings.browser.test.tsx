import { act, render, type Screen } from "../../../test/render";
import { RegistryProvider } from "@effect/atom-react";
import { DEFAULT_SERVER_SETTINGS, type StorageCleanupReport } from "@t3tools/contracts/settings";
import { type ReactNode } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";

const state = vi.hoisted(() => ({
  settings: {} as typeof DEFAULT_SERVER_SETTINGS,
  targets: [] as Array<{
    environmentId: string;
    settings: typeof DEFAULT_SERVER_SETTINGS;
    capabilities?: Record<string, boolean>;
  }>,
  offlineEnvironmentIds: [] as string[],
  run: vi.fn(),
  update: vi.fn(),
  report: null as StorageCleanupReport | null,
}));

vi.mock(import("../../state/server"), async (original) => {
  const actual = await original();
  const { Atom } = await import("effect/reactivity");
  const report = Atom.make(() => ({ _tag: "Success", value: state.report, waiting: false }));
  const allowed = Atom.make(true);
  return {
    ...actual,
    serverEnvironment: {
      ...actual.serverEnvironment,
      storageCleanupReport: (() => report) as never,
      runStorageCleanup: {
        ...actual.serverEnvironment.runStorageCleanup,
        permissionAtom: () => allowed,
      },
    },
  };
});
vi.mock(import("../../state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: (() => state.run) as never,
}));
vi.mock(import("./SettingsScopeContext"), async (original) => ({
  ...(await original()),
  useSettingsScope: (() => {
    const connectedEnvironments = state.targets.map(
      ({ environmentId, settings, capabilities }) => ({
        environmentId,
        label: environmentId,
        serverConfig: {
          settings,
          environment: {
            capabilities: {
              storageCleanup: true,
              storageCleanupRun: true,
              settledWorktreeCleanup: true,
              worktreesDirectory: true,
              ...capabilities,
            },
          },
        },
      }),
    );
    const offline = state.offlineEnvironmentIds.map((environmentId) => ({
      environmentId,
      label: environmentId,
      serverConfig: null,
    }));
    const environments = [...connectedEnvironments, ...offline];
    return {
      scope: { kind: "all", environmentIds: environments.map((entry) => entry.environmentId) },
      environment: environments.length === 1 ? environments[0]! : null,
      environments,
      connectedEnvironments,
      targets: state.targets,
      target: null,
    };
  }) as never,
}));
vi.mock(import("./useScopedSettings"), async (original) => ({
  ...(await original()),
  useScopedSettings: (() => state.settings) as never,
  useScopedSettingsMixed: () => false,
  useScopedSettingsWriteAllowed: () => true,
  useUpdateScopedSettings: () => state.update,
  useClearScopedSettings: () => vi.fn(),
}));
vi.mock(import("./settingsLayout"), async (original) => ({
  ...(await original()),
  SettingsPageContainer: (({ children }: { children: ReactNode }) => children) as never,
  SettingsRow: ({ title, description, status, control, children }) => (
    <div>
      <h3>{title}</h3>
      {description}
      {status && (
        <div
          data-testid={`${title === "Delete old browser artifacts" ? "artifact" : "logs"}-retention-status`}
        >
          {status}
        </div>
      )}
      {control}
      {children}
    </div>
  ),
  SettingResetButton: (() => null) as never,
}));
vi.mock(import("../ui/toast"), async (original) => {
  const actual = await original();
  return { ...actual, toastManager: { ...actual.toastManager, add: vi.fn() } };
});

vi.mock("../chat/GlobalVoiceInputIndicator", () => ({ GlobalVoiceInputIndicator: () => null }));

import { AppRouteModal } from "../AppRouteModal";
import { StorageCleanupSections, WorktreesDirectoryRow } from "./StorageSettings";

function setup() {
  state.settings = {
    ...DEFAULT_SERVER_SETTINGS,
    storageCleanup: {
      worktreeKeepWhen: "uncommitted-changes",
      worktreeAfterDays: null,
      worktreeSettledAfterDays: null,
      worktreeOnMerge: false,
      worktreeOnDelete: false,
      worktreeUnchanged: false,
      browserArtifactsAfterDays: null,
      logsAfterDays: null,
    },
    projectSettingsOverrides: {},
  };
  state.targets = ["env-a", "env-b"].map((environmentId) => ({
    environmentId,
    settings: state.settings,
  }));
  state.offlineEnvironmentIds = [];
  state.report = null;
  state.run.mockReset();
  state.update.mockReset();
}

function setRepositoryLocationSupport(...support: ReadonlyArray<boolean | undefined>) {
  state.targets = support.map((repositoryWorktreesDirectory, index) => ({
    environmentId: `env-${index}`,
    settings: state.settings,
    capabilities:
      repositoryWorktreesDirectory === undefined ? {} : { repositoryWorktreesDirectory },
  }));
}

const panel = () => (
  <RegistryProvider>
    <StorageCleanupSections />
  </RegistryProvider>
);

const rule = "Delete old browser artifacts";
const ruleSwitch = (screen: Screen) => screen.getByRole("switch", { name: rule });
const daysInput = (screen: Screen) => screen.getByLabelText(`${rule} in days`);
const saves = () => state.update.mock.calls.map(([patch]) => patch.storageCleanup);
const withSavedAge = (days: number) => {
  state.settings = {
    ...state.settings,
    storageCleanup: { ...state.settings.storageCleanup, browserArtifactsAfterDays: days },
  };
};

it("saves a newly enabled retention rule only once its age is committed", async () => {
  setup();
  await using screen = await render(panel());
  await userEvent.click(ruleSwitch(screen));
  expect(state.update).not.toHaveBeenCalled();
  await expect.element(ruleSwitch(screen)).toBeChecked();
  await expect.element(daysInput(screen)).toHaveFocus();

  await userEvent.fill(daysInput(screen), "30");
  await userEvent.keyboard("{Enter}");
  expect(saves()).toEqual([{ browserArtifactsAfterDays: 30 }]);
  await expect.element(daysInput(screen)).toHaveFocus();
  await expect.element(ruleSwitch(screen)).toBeChecked();
});

it("discards an unsaved edit to a saved retention age on Escape without closing Settings", async () => {
  setup();
  withSavedAge(30);
  await using _screen = await render(
    <RegistryProvider>
      <AppRouteModal label="Settings">
        <StorageCleanupSections />
      </AppRouteModal>
    </RegistryProvider>,
    { router: "/settings/storage" },
  );
  const settings = page.getByRole("dialog", { name: "Settings" });
  const input = page.getByLabelText(`${rule} in days`);
  await expect.element(settings).toHaveFocus();

  for (const edit of ["1", "", "+"]) {
    await userEvent.fill(input, edit);
    await userEvent.keyboard("{Escape}");
    await expect.element(settings).toHaveAttribute("data-open");
    await expect.element(input).toHaveValue("30");
    await expect.element(input).toHaveFocus();
    expect(state.update).not.toHaveBeenCalled();
  }

  await userEvent.keyboard("5");
  await expect.element(input).toHaveValue("5");
  await userEvent.keyboard("{Escape}");
  await expect.element(settings).toHaveAttribute("data-open");
  await expect.element(input).toHaveValue("30");
  await expect.element(input).toHaveFocus();
  expect(state.update).not.toHaveBeenCalled();

  const paste = (text: string) =>
    act(() => {
      const clipboardData = new DataTransfer();
      clipboardData.setData("text/plain", text);
      input
        .element()
        .dispatchEvent(
          new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }),
        );
    });

  await paste("1");
  await expect.element(input).toHaveValue("1");
  await userEvent.keyboard("{Escape}");
  await expect.element(settings).toHaveAttribute("data-open");
  await expect.element(input).toHaveValue("30");
  await expect.element(input).toHaveFocus();
  expect(state.update).not.toHaveBeenCalled();

  await paste("+");
  await expect.element(input).toHaveValue("30");
  await userEvent.keyboard("{Escape}");
  await expect.element(settings).not.toBeInTheDocument();
  expect(state.update).not.toHaveBeenCalled();
});

it("keeps Settings and the typed age open on an IME Escape", async () => {
  setup();
  withSavedAge(30);
  await using _screen = await render(
    <RegistryProvider>
      <AppRouteModal label="Settings">
        <StorageCleanupSections />
      </AppRouteModal>
    </RegistryProvider>,
    { router: "/settings/storage" },
  );
  const settings = page.getByRole("dialog", { name: "Settings" });
  const input = page.getByLabelText(`${rule} in days`);
  await userEvent.fill(input, "5");

  for (const composition of [
    { isComposing: true, keyCode: 27 },
    { isComposing: false, keyCode: 229 },
  ]) {
    await act(() =>
      input.element().dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          ...composition,
          bubbles: true,
          cancelable: true,
        }),
      ),
    );
    await expect.element(settings).toHaveAttribute("data-open");
    await expect.element(input).toHaveValue("5");
  }
  expect(state.update).not.toHaveBeenCalled();
});

it("saves a stepped first age only once it is committed", async () => {
  setup();
  await using screen = await render(panel());
  await userEvent.click(ruleSwitch(screen));
  await userEvent.click(screen.getByRole("button", { name: `Increase ${rule}` }));
  await userEvent.keyboard("{ArrowUp}");
  await expect.element(daysInput(screen)).toHaveValue("10");
  expect(state.update).not.toHaveBeenCalled();
  await userEvent.keyboard("{Enter}");
  expect(saves()).toEqual([{ browserArtifactsAfterDays: 10 }]);
});

const locationRow = () => (
  <RegistryProvider>
    <WorktreesDirectoryRow />
  </RegistryProvider>
);

async function enterLocation(screen: Screen, value: string) {
  const input = screen.getByRole("textbox", { name: "Worktree location" });
  await userEvent.fill(input, value);
  await userEvent.tab();
}

it("refuses relative worktree locations unless every connected server supports them", async () => {
  setup();
  state.settings = { ...state.settings, worktreesDirectory: "/srv/worktrees" };
  setRepositoryLocationSupport(undefined, true);
  await using screen = await render(locationRow());
  const input = screen.getByRole("textbox", { name: "Worktree location" });

  for (const relative of [".claude/worktrees", "C:worktrees", "~worktrees"]) {
    await enterLocation(screen, relative);
    await expect.element(screen.getByRole("alert")).toMatchTextContent(/on env-0 to use/);
    await expect.element(input).toHaveValue(relative);
    await expect.element(input).toHaveAttribute("aria-invalid", "true");
  }
  expect(state.update).not.toHaveBeenCalled();

  for (const absolute of [
    "~/worktrees",
    "~",
    "/tmp/worktrees",
    "D:\\worktrees",
    "\\\\host\\wt",
    "",
  ]) {
    state.update.mockReset();
    await enterLocation(screen, absolute);
    expect(state.update).toHaveBeenCalledExactlyOnceWith(
      { worktreesDirectory: absolute },
      expect.anything(),
    );
    await expect.element(screen.getByRole("alert")).not.toBeInTheDocument();
    await expect.element(input).not.toHaveAttribute("aria-invalid");
  }

  state.update.mockReset();
  await enterLocation(screen, "'/tmp/my worktrees'");
  await expect.element(input).toHaveValue("/tmp/my worktrees");
  expect(state.update).toHaveBeenCalledExactlyOnceWith(
    { worktreesDirectory: "/tmp/my worktrees" },
    expect.anything(),
  );
});

it("saves relative worktree locations when every connected server supports them", async () => {
  setup();
  setRepositoryLocationSupport(false);
  await using screen = await render(locationRow());

  await expect
    .element(screen.getByRole("textbox", { name: "Worktree location" }))
    .not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("combobox", { name: "Worktree location mode" }));
  await userEvent.click(screen.getByRole("option", { name: "Inside the project" }));
  await expect.element(screen.getByRole("alert")).toMatchTextContent(/on env-0 to use/);
  await expect
    .element(screen.getByRole("textbox", { name: "Worktree location" }))
    .toHaveValue(".worktrees");
  expect(state.update).not.toHaveBeenCalled();

  setRepositoryLocationSupport(true, true);
  state.offlineEnvironmentIds = ["env-offline"];
  await screen.rerender(locationRow());
  await userEvent.click(screen.getByRole("combobox", { name: "Worktree location mode" }));
  await userEvent.click(screen.getByRole("option", { name: "Inside the project" }));
  expect(state.update).toHaveBeenCalledExactlyOnceWith(
    { worktreesDirectory: ".worktrees" },
    expect.anything(),
  );
  await enterLocation(screen, ".claude/worktrees");
  expect(state.update).toHaveBeenLastCalledWith(
    { worktreesDirectory: ".claude/worktrees" },
    expect.anything(),
  );

  state.update.mockReset();
  for (const invalid of ["../escape", ".git/worktrees", "a/../b"]) {
    await enterLocation(screen, invalid);
    await expect.element(screen.getByRole("alert")).toMatchTextContent(/plain folder inside/);
  }
  expect(state.update).not.toHaveBeenCalled();
});

it("selects the project folder and opens an empty custom folder without saving it", async () => {
  setup();
  setRepositoryLocationSupport(true);
  await using screen = await render(locationRow());

  await userEvent.click(screen.getByRole("combobox", { name: "Worktree location mode" }));
  await userEvent.click(screen.getByRole("option", { name: "Inside the project" }));
  expect(state.update).toHaveBeenCalledExactlyOnceWith(
    { worktreesDirectory: ".worktrees" },
    expect.anything(),
  );

  state.update.mockReset();
  await userEvent.click(screen.getByRole("combobox", { name: "Worktree location mode" }));
  await userEvent.click(screen.getByRole("option", { name: "Custom folder" }));
  await expect.element(screen.getByRole("textbox", { name: "Worktree location" })).toHaveValue("");
  expect(state.update).not.toHaveBeenCalled();
  await enterLocation(screen, "/srv/worktrees");
  expect(state.update).toHaveBeenCalledExactlyOnceWith(
    { worktreesDirectory: "/srv/worktrees" },
    expect.anything(),
  );
});

it("follows the saved location once the server applies a cleared project folder", async () => {
  setup();
  setRepositoryLocationSupport(true);
  await using screen = await render(locationRow());
  const applyServerValue = async (worktreesDirectory: string) => {
    state.settings = { ...state.settings, worktreesDirectory };
    setRepositoryLocationSupport(true);
    await screen.rerender(locationRow());
  };

  await userEvent.click(screen.getByRole("combobox", { name: "Worktree location mode" }));
  await userEvent.click(screen.getByRole("option", { name: "Inside the project" }));
  await applyServerValue(".worktrees");
  await enterLocation(screen, "");
  expect(state.update).toHaveBeenLastCalledWith({ worktreesDirectory: "" }, expect.anything());
  await applyServerValue("");

  await expect
    .element(screen.getByRole("combobox", { name: "Worktree location mode" }))
    .toHaveTextContent("T3 home folder");
  await expect
    .element(screen.getByRole("textbox", { name: "Worktree location" }))
    .not.toBeInTheDocument();
});
