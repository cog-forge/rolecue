"use client";
import dynamic from "next/dynamic";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { Button } from "@/components/ui/button";
import { avatarKeys, listAvatars } from "../api/inventory";

const Studio = dynamic(() => import("./studio"), {
  ssr: false,
  loading: () => <p>Đang mở studio…</p>,
});

export function Playground({ compare = false }: { compare?: boolean }) {
  const { id } = useSessionUser();
  if (!compare) return <Inventory key={id} />;
  return (
    <main className="mx-auto max-w-[1440px] space-y-4 p-4 md:p-8">
      <header>
        <p className="text-xs font-semibold tracking-widest text-blue-600">
          DEV / PHASE 1.5
        </p>
        <h1 className="text-3xl font-semibold tracking-tight">
          Avatar Playground
        </h1>
        <p className="text-sm text-muted-foreground">
          Hai bên dùng chung góc máy và âm thanh. Quan sát ánh mắt, bóng dưới
          cằm và phản xạ trên môi khi phát audio.
        </p>
      </header>
      <div className="grid grid-cols-2 gap-4 font-semibold">
        <p>A · Trước tối ưu</p>
        <p>B · Sau tối ưu</p>
      </div>
      <Studio key={id} ids={["before", "after"]} userId={id} />
    </main>
  );
}

function Inventory() {
  const { id } = useSessionUser();
  const inventory = useInfiniteQuery({
    queryKey: [...avatarKeys.lists(id), "playground"],
    initialPageParam: 1,
    queryFn: ({ pageParam, signal }) => listAvatars(pageParam, signal),
    getNextPageParam: ({ pagination: p }) =>
      p.offset + p.limit < p.total ? p.offset / p.limit + 2 : undefined,
  });
  const items = inventory.data?.pages.flatMap((page) => page.items) ?? [];
  const [selected, setSelected] = useState(["", ""]);
  const ids = selected.map(
    (value, index) =>
      items.find((item) => item.id === value)?.id ??
      items[index]?.id ??
      items[0]?.id,
  );
  return (
    <main className="mx-auto max-w-[1440px] space-y-5 p-4 md:p-8">
      <header>
        <p className="text-xs font-semibold tracking-widest text-blue-600">
          DEV / PHASE 0
        </p>
        <h1 className="text-3xl font-semibold tracking-tight">
          Avatar Playground
        </h1>
        <p className="text-sm text-muted-foreground">
          Chọn cùng một avatar để so ánh sáng và biểu cảm. Hai bên dùng chung
          clip và âm thanh.
        </p>
      </header>
      {inventory.isPending ? (
        <p role="status">Đang đọc kho avatar…</p>
      ) : inventory.isError ? (
        <p role="alert">
          Không đọc được kho.{" "}
          <Button onClick={() => void inventory.refetch()}>Thử lại</Button>
        </p>
      ) : !items.length ? (
        <p>Kho của bạn chưa có avatar.</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4">
            {ids.map((value, i) => (
              <label
                key={i}
                className="flex min-w-0 items-center gap-3 font-semibold"
              >
                {i ? "B" : "A"}
                <select
                  className="min-w-0 flex-1 rounded-lg border bg-background p-2 text-sm"
                  value={value}
                  onChange={(e) =>
                    setSelected(
                      selected.map((v, j) => (i === j ? e.target.value : v)),
                    )
                  }
                >
                  {items.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          {inventory.hasNextPage && (
            <Button
              variant="outline"
              disabled={inventory.isFetchingNextPage}
              onClick={() => void inventory.fetchNextPage()}
            >
              Xem thêm avatar
            </Button>
          )}
          <Studio ids={ids} userId={id} />
        </>
      )}
    </main>
  );
}
