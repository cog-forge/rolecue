/** The interview room is a stage of its own: the workspace's pastel theme stops at its door (globals.css). */
export default function RoomLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div data-rolecue-theme="room" className="contents">
      {children}
    </div>
  );
}
