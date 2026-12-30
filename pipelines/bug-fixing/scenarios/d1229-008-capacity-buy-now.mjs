// An account with a running block: no "When should it start?" choice, one Buy now button.
import { capacityDialog } from "./_capacity.mjs";
export default {
  name: "d1229-008-capacity-buy-now",
  ...capacityDialog({
    limit: 200,
    blocks: [
      {
        coins: 1,
        questions: 100,
        starts_at: "2026-12-20T08:00:00Z",
        expires_at: "2027-01-19T08:00:00Z",
      },
    ],
  }),
};
