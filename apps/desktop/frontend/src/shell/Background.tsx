import { SHELL_BACKGROUND_COLOR } from "@/lib/background";

type BackgroundProps = {
  /** The image to paint, or null for the plain color alone. */
  imageUrl: string | null;
};

export function Background({ imageUrl }: BackgroundProps) {
  return (
    <div
      className="pointer-events-none fixed inset-0 -z-10 bg-cover bg-top bg-no-repeat"
      aria-hidden="true"
      style={{
        backgroundColor: SHELL_BACKGROUND_COLOR,
        backgroundImage: imageUrl ? `url('${imageUrl}')` : undefined,
      }}
    />
  );
}
