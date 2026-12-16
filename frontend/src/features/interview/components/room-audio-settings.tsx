"use client";
import { useTranslations } from "next-intl";
import { Settings2, RotateCcw } from "lucide-react";
import { Toolbar } from "radix-ui";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { useMicrophone } from "../audio/use-microphone";
import { roomGlass, roomIconButton } from "./room-control-button";
import { microphoneMessage } from "@/features/interview-setup/lib/microphone-messages";

export type CameraView = "conversation" | "close";
export function RoomAudioSettings({
  microphone,
  cameraView,
  onCameraViewChange,
  onReset,
  sceneReady,
}: {
  microphone: ReturnType<typeof useMicrophone>;
  cameraView: CameraView;
  onCameraViewChange: (view: CameraView) => void;
  onReset: () => void;
  sceneReady: boolean;
}) {
  const t = useTranslations("candidate.interviewRoom.audioSettings");
  const tPreflight = useTranslations("candidate.setup.preflight");
  const state = microphone.snapshot;
  const active = state.stream !== null;
  const selectedMissing =
    state.selectedDeviceId !== "default" &&
    !state.devices.some((device) => device.deviceId === state.selectedDeviceId);
  return (
    <Popover>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Toolbar.Button asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label={t("title")}
                className={roomIconButton}
              >
                <Settings2
                  aria-hidden
                  className="size-[45%]"
                  strokeWidth={1.5}
                />
              </Button>
            </Toolbar.Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent side="top">{t("title")}</TooltipContent>
      </Tooltip>
      <PopoverContent
        aria-label={t("title")}
        side="top"
        sideOffset={16}
        collisionPadding={12}
        className={`w-[min(18rem,calc(100vw-24px))] space-y-4 rounded-2xl p-4 motion-reduce:animate-none! ${roomGlass}`}
      >
        <div className="flex items-center gap-2 text-sm font-medium">
          <Settings2 aria-hidden className="size-4" />
          {t("title")}
        </div>
        <div className="space-y-2">
          <label
            htmlFor="room-microphone-input"
            className="text-xs text-(--rolecue-on-dark-muted)"
          >
            {t("microphoneInput")}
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
            <SelectContent>
              <SelectItem value="default">{t("systemDefault")}</SelectItem>
              {selectedMissing && (
                <SelectItem value={state.selectedDeviceId} disabled>
                  {t("unavailableDevice")}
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
        </div>
        <p className="text-xs leading-relaxed text-(--rolecue-on-dark-muted)">
          {t("localPreviewNote")}
        </p>
        {state.actualDeviceLabel && (
          <p className="text-xs text-(--rolecue-on-dark-muted)">
            {t("currentInput", { label: state.actualDeviceLabel })}
          </p>
        )}
        {state.analysisWarning && (
          <div className="space-y-2">
            <p
              role="status"
              className="text-xs leading-relaxed text-(--rolecue-on-dark-muted)"
            >
              {microphoneMessage(state.analysisWarning, tPreflight)}
            </p>
            <Button
              variant="secondary"
              className="cursor-pointer"
              onClick={microphone.retryAnalysis}
            >
              {t("retryMeter")}
            </Button>
          </div>
        )}
        {state.deviceWarning && (
          <div className="space-y-2">
            <p role="status" className="text-xs text-(--rolecue-on-dark-muted)">
              {microphoneMessage(state.deviceWarning, tPreflight)}
            </p>
            <Button
              variant="secondary"
              className="cursor-pointer"
              onClick={() => {
                void microphone.refreshDevices();
              }}
            >
              {t("refreshInputs")}
            </Button>
          </div>
        )}
        {state.readiness === "interrupted" && (
          <Button
            variant="secondary"
            className="cursor-pointer"
            onClick={() => {
              void microphone.retry();
            }}
          >
            {t("retryMicrophone")}
          </Button>
        )}
        <Button
          variant="secondary"
          className="cursor-pointer"
          disabled={!active && !state.requestPending}
          onClick={microphone.stop}
        >
          {t("stopMicrophone")}
        </Button>
        <div className="space-y-3 border-t border-white/10 pt-4">
          <h3 className="text-xs font-medium text-(--rolecue-on-dark-muted)">
            {t("interviewerView")}
          </h3>
          <RadioGroup
            aria-label={t("interviewerView")}
            value={cameraView}
            disabled={!sceneReady}
            onValueChange={(value) => {
              if (value === "conversation" || value === "close")
                onCameraViewChange(value);
            }}
            className="flex flex-wrap gap-4"
          >
            <label className="flex min-h-9 cursor-pointer items-center gap-2 text-xs">
              <RadioGroupItem
                value="conversation"
                className="border-white/40"
              />
              {t("viewConversation")}
            </label>
            <label className="flex min-h-9 cursor-pointer items-center gap-2 text-xs">
              <RadioGroupItem value="close" className="border-white/40" />
              {t("viewCloser")}
            </label>
          </RadioGroup>
          <Button
            variant="secondary"
            disabled={!sceneReady}
            onClick={onReset}
            className="h-10 cursor-pointer text-xs"
          >
            <RotateCcw aria-hidden />
            {t("resetView")}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
