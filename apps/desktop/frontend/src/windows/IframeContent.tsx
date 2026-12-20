import { FRAME_PERMISSIONS } from "@/lib/framePermissions";

type IframeContentProps = {
  title: string;
  url: string;
};

export function IframeContent({ title, url }: IframeContentProps) {
  return (
    <iframe
      title={title}
      src={url}
      className="h-full w-full border-0"
      allow={FRAME_PERMISSIONS}
    />
  );
}
