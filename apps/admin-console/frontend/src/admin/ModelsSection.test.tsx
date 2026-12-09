import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import "@/lib/i18n";
import { ApiError } from "@/api/client";
import type { ModelSettings } from "@/api/cluster";
import { cleaned, emptyFields, ModelsSection, refusalReason } from "./ModelsSection";

const settings: ModelSettings = {
  enabled: true,
  gpuAcceleration: false,
  instances: [],
  providers: [
    {
      name: "infomaniak",
      apiBase: "https://api.infomaniak.com/1/ai/1/openai/v1",
      apiKeyProperty: "infomaniak_api_key",
      models: [{ name: "gemma-4-31b", model: "google/gemma-4-31B-it" }],
    },
  ],
};

function render(s: ModelSettings) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(["cluster", "models"], { cluster: "demo", settings: s, models: [] });
  client.setQueryData(["credentials"], []);
  return renderToString(
    <QueryClientProvider client={client}>
      <ModelsSection />
    </QueryClientProvider>,
  );
}

describe("the fields a commit needs", () => {
  it("finds none in complete settings", () => {
    expect(emptyFields(settings).size).toBe(0);
  });

  it("names every empty field of a row added and left blank", () => {
    const blank: ModelSettings = {
      ...settings,
      instances: [{ name: "", modelId: " " }],
      providers: [{ ...settings.providers[0], apiBase: "", models: [{ name: "x", model: "" }] }],
    };
    expect([...emptyFields(blank)].sort()).toEqual(["i0.modelId", "i0.name", "p0.apiBase", "p0.m0.model"]);
  });
});

describe("the API a provider speaks", () => {
  const mistral: ModelSettings = { ...settings, providers: [{ ...settings.providers[0], api: "mistral" }] };

  it("is sent with the settings", () => {
    expect(cleaned(mistral).providers[0].api).toBe("mistral");
  });

  it("is left out when it is the default", () => {
    expect(cleaned(settings).providers[0].api).toBeUndefined();
    const openai: ModelSettings = { ...settings, providers: [{ ...settings.providers[0], api: "openai" }] };
    expect(cleaned(openai).providers[0].api).toBeUndefined();
  });

  it("is shown as the provider's choice", () => {
    expect(render(mistral)).toMatch(/<option value="mistral" selected="">/);
  });
});

describe("a refusal from the director", () => {
  it("is shown as its reason, without the request it answered", () => {
    const err = new ApiError(
      "API /cluster/models failed: 422: invalid model settings: model 1 of this cluster: the instance name is empty",
      undefined,
      422,
      "invalid model settings: model 1 of this cluster: the instance name is empty",
    );
    expect(refusalReason(err)).toBe("model 1 of this cluster: the instance name is empty");
  });

  it("has no reason when the answer carried none", () => {
    expect(refusalReason(new Error("network"))).toBeUndefined();
  });
});

describe("ModelsSection", () => {
  it("says a model of this cluster is not offered while GPUs are off", () => {
    expect(render({ ...settings, instances: [{ name: "qwen", modelId: "Qwen/Qwen3-8B" }] })).toContain(
      "the gateway does not offer these models",
    );
  });

  it("says nothing of GPUs when there is no model of this cluster", () => {
    expect(render(settings)).not.toContain("the gateway does not offer these models");
  });
});
