import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { fetchPrefs, fetchBackgroundBlob } from "@/api/prefs";
import { getAccessToken, isEdgeSession } from "@/auth/oidc";
import { DEFAULT_SHELL_BACKGROUND } from "@/lib/background";
import { useBrandBackground } from "@/lib/brand";
import { PREFS_FRESH_MS } from "@/lib/queryClient";
import {
  DEFAULT_BACKGROUND,
  chosenBackground,
  clusterBackgroundAddress,
  recallBackground,
  rememberBackground,
} from "@/lib/backgroundChoice";

/**
 * The image the desktop paints as its background, or null for none yet.
 *
 * The person's own background, else the workspace's, else the cluster's
 * (named by brand.json), else the built-in one. The choice this browser
 * remembers is painted at once, and the preferences and the brand correct it
 * when they answer (lib/backgroundChoice.js). A person's own
 * background needs their session: behind the edge the browser's cookie
 * carries it and the address is painted as it is; with a bearer held in the
 * page the image is fetched with it and painted from the bytes.
 */
export function useShellBackgroundUrl(): string | null {
  const [remembered] = useState(() => recallBackground(window.localStorage));
  const [objectUrl, setObjectUrl] = useState<string | null>(null);

  const prefsQuery = useQuery({
    queryKey: ["prefs"],
    queryFn: fetchPrefs,
    // Fetched once with the preferences store's question on the same load.
    staleTime: PREFS_FRESH_MS,
  });

  const brandBackground = useBrandBackground();
  const cluster = brandBackground === undefined ? undefined : clusterBackgroundAddress(brandBackground);
  const choice = chosenBackground(prefsQuery.data, remembered, prefsQuery.isError, cluster);
  const address = choice && choice !== DEFAULT_BACKGROUND ? choice : null;
  const withBearer = Boolean(address) && !isEdgeSession() && Boolean(getAccessToken());

  const answered = Boolean(prefsQuery.data);
  useEffect(() => {
    // Nothing yet is not a choice: it would forget the one remembered.
    if (answered && choice) rememberBackground(window.localStorage, choice);
  }, [answered, choice]);

  const blobQuery = useQuery({
    queryKey: ["prefs", "background-blob", address],
    queryFn: () => fetchBackgroundBlob(address ?? undefined),
    enabled: withBearer,
    // The address names one version of the image.
    staleTime: Infinity,
  });

  useEffect(() => {
    if (!blobQuery.data) {
      setObjectUrl(null);
      return;
    }
    const url = URL.createObjectURL(blobQuery.data);
    setObjectUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [blobQuery.data]);

  if (choice === null) return null;
  if (choice === DEFAULT_BACKGROUND) return DEFAULT_SHELL_BACKGROUND;
  if (withBearer) return objectUrl;
  return address;
}

export function useInvalidateShellBackground(queryClient: { invalidateQueries: (opts: { queryKey: string[] }) => Promise<unknown> }) {
  return async () => {
    // Every background query's key begins with "prefs".
    await queryClient.invalidateQueries({ queryKey: ["prefs"] });
  };
}
