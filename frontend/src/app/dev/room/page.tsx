import { notFound } from "next/navigation";
import { RoomReview } from "@/features/avatar/playground/room-review";

export default function Page() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <RoomReview />;
}
