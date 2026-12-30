"use client";
import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import {
  Ellipsis,
  Keyboard,
  MessagesSquare,
  type LucideIcon,
} from "lucide-react";
import { Popover as PopoverPrimitive, Toolbar } from "radix-ui";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { microphoneMessage } from "@/features/interview-setup/lib/microphone-messages";
import type { useMicrophone } from "../audio/use-microphone";
import { useVoiceInterruptToggle } from "../session/use-voice-interrupt";
import { roomGlass, roomIconButton } from "./room-control-button";

export type CameraView = "conversation" | "close";

const quiet =
  "h-10 cursor-pointer bg-white/10 text-(--rolecue-on-dark) hover:bg-white/20 hover:text-(--rolecue-on-dark)";

/** What is needed now and then: the conversation so far, typing, the microphone and the view. */
export function RoomMore({
  microphone,
  cameraView,
  onCameraViewChange,
  sceneReady,
  transcriptOpen,
  onTranscriptToggle,
  onType,
}: {
  microphone: ReturnType<typeof useMicrophone>;
  cameraView: CameraView;
  onCameraViewChange: (view: CameraView) => void;
  sceneReady: boolean;
  transcriptOpen: boolean;
  onTranscriptToggle: () => void;
  /** Opens the editor. Left out when no answer can be typed now. */
  onType?: () => void;
}) {
  const t = useTranslations("candidate.interviewRoom");
  const tPreflight = useTranslations("candidate.setup.preflight");
  const voice = useVoiceInterruptToggle();
  const state = microphone.snapshot;
  const selectedMissing =
    state.selectedDeviceId !== "default" &&
    !state.devices.some((device) => device.deviceId === state.selectedDeviceId);
  return (
    <Popover>
      <Toolbar.Button asChild>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t("more.title")}
            title={t("more.title")}
            className={cn(roomIconButton, "data-[state=open]:bg-white/15")}
          >
            <Ellipsis aria-hidden className="size-[45%]" strokeWidth={1.6} />
          </Button>
        </PopoverTrigger>
      </Toolbar.Button>
      <PopoverContent
        aria-label={t("more.title")}
        side="top"
        sideOffset={14}
        collisionPadding={12}
        className={cn(
          "max-h-(--radix-popover-content-available-height) w-[min(19rem,calc(100vw-24px))] space-y-4 overflow-y-auto rounded-3xl p-4 motion-reduce:animate-none!",
          roomGlass,
        )}
      >
        {onType && (
          <PopoverPrimitive.Close asChild>
            <button
              type="button"
              onClick={onType}
              className="flex min-h-10 w-full cursor-pointer items-center gap-3 rounded-xl text-left text-sm font-medium outline-none hover:text-white focus-visible:ring-2 focus-visible:ring-white/60"
            >
              <RowIcon icon={Keyboard} />
              {t("answer.typeInstead")}
            </button>
          </PopoverPrimitive.Close>
        )}
        <Row icon={MessagesSquare} label={t("more.conversation")}>
          <Switch
            aria-controls="room-transcript"
            checked={transcriptOpen}
            onCheckedChange={onTranscriptToggle}
            aria-label={t("more.conversation")}
          />
        </Row>
        {voice?.offered && (
          <div className="space-y-1">
            <Row label={t("speech.voiceInterrupt")}>
              <Switch
                checked={voice.enabled}
                onCheckedChange={(on) => voice.setEnabled(on)}
                aria-label={t("speech.voiceInterrupt")}
              />
            </Row>
            <p className="text-xs text-(--rolecue-on-dark-muted)">
              {t("speech.voiceInterruptHint")}
            </p>
          </div>
        )}
        <div className="space-y-2 border-t border-white/10 pt-4">
          <label
            htmlFor="room-microphone-input"
            className="text-sm font-medium"
          >
            {t("audioSettings.microphoneInput")}
          </label>
          <Select
            value={state.selectedDeviceId}
            onValueChange={(id) => {
              void microphone.selectDevice(id);
            }}
            disabled={state.requestPending}
          >
            <SelectTrigger
              id="room-microphone-input"
              className="h-11 w-full cursor-pointer border-white/20 bg-white/5 text-(--rolecue-on-dark)"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper" sideOffset={4} align="start">
              <SelectItem value="default">
                {t("audioSettings.systemDefault")}
              </SelectItem>
              {selectedMissing && (
                <SelectItem value={state.selectedDeviceId} disabled>
                  {t("audioSettings.unavailableDevice")}
                </SelectItem>
              )}
              {state.devices
                .filter((device) => device.deviceId !== "default")
                .map((device) => (
                  <SelectItem key={device.deviceId} value={device.deviceId}>
                    {device.label}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
          {state.analysisWarning && (
            <Warning
              text={microphoneMessage(state.analysisWarning, tPreflight)}
              action={t("audioSettings.retryMeter")}
              onAction={microphone.retryAnalysis}
            />
          )}
          {state.deviceWarning && (
            <Warning
              text={microphoneMessage(state.deviceWarning, tPreflight)}
              action={t("audioSettings.refreshInputs")}
              onAction={() => void microphone.refreshDevices()}
            />
          )}
          {state.readiness === "interrupted" && (
            <Button
              variant="ghost"
              className={quiet}
              onClick={() => void microphone.retry()}
            >
              {t("audioSettings.retryMicrophone")}
            </Button>
          )}
          {(state.stream !== null || state.requestPending) && (
            <Button variant="ghost" className={quiet} onClick={microphone.stop}>
              {t("audioSettings.stopMicrophone")}
            </Button>
          )}
        </div>
        <div className="space-y-2 border-t border-white/10 pt-4">
          <p className="text-sm font-medium" id="room-view">
            {t("audioSettings.interviewerView")}
          </p>
          <RadioGroup
            aria-labelledby="room-view"
            value={cameraView}
            disabled={!sceneReady}
            onValueChange={(value) => {
              if (value === "conversation" || value === "close")
                onCameraViewChange(value);
            }}
            className="flex flex-wrap gap-5"
          >
            {(["conversation", "close"] as const).map((value) => (
              <label
                key={value}
                className="flex min-h-10 cursor-pointer items-center gap-2 text-sm"
              >
                <RadioGroupItem value={value} className="border-white/40" />
                {t(
                  value === "close"
                    ? "audioSettings.viewCloser"
                    : "audioSettings.viewConversation",
                )}
              </label>
            ))}
          </RadioGroup>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function RowIcon({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <Icon
      aria-hidden
      className="size-4 shrink-0 text-(--rolecue-on-dark-muted)"
    />
  );
}

function Row({
  icon,
  label,
  children,
}: {
  icon?: LucideIcon;
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-10 items-center gap-3 text-sm font-medium">
      {icon && <RowIcon icon={icon} />}
      <span className="flex-1">{label}</span>
      {children}
    </div>
  );
}

function Warning({
  text,
  action,
  onAction,
}: {
  text: string;
  action: string;
  onAction: () => void;
}) {
  return (
    <div className="space-y-2">
      <p
        role="status"
        className="text-xs leading-relaxed text-(--rolecue-on-dark-muted)"
      >
        {text}
      </p>
      <Button variant="ghost" className={quiet} onClick={onAction}>
        {action}
      </Button>
    </div>
  );
}
