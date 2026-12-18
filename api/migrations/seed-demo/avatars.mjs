import { id, day, mediaPrefix } from "./core.mjs";
import { names, users, workspaces, poolUsers, poolNames } from "./accounts.mjs";
import { avatarCounts, models, avatarDesigns, listingSpecs, voices } from "./catalog.mjs";

export function ownAvatar(owner, index = 0) {
  return {
    id: id("avatar", owner.id, index),
    asset: id("asset", owner.id, index),
    inventory: id("inventory", owner.id),
    owner,
    model: (workspaces.indexOf(owner) + index) % models.length,
  };
}

export function demoModelKey(asset) {
  return `${mediaPrefix}/models/${asset}.vrm`;
}

export function avatarFixtures(add, transaction, time) {
  for (const voice of voices) add("voices", voice);
  for (const [i, owner] of workspaces.entries()) {
    const capacity = i === 0 ? 5 : 3;
    add("inventories", {
      id: id("inventory", owner.id),
      user_id: owner.id,
      slot: capacity,
    });
    if (capacity > 3) {
      transaction(
        `avatar-slots/${owner.id}`,
        owner.id,
        "system",
        capacity - 3,
        `Avatar inventory, ${capacity - 3} slots`,
        time(-7 * day),
      );
    }
    for (let index = 0; index < avatarCounts[i]; index++) {
      const avatar = ownAvatar(owner, index);
      const at = time(-(100 - index) * day);
      add("avatar_assets", {
        id: avatar.asset,
        created_by: owner.id,
        model_path: demoModelKey(avatar.asset),
        status: i === 7 && index === 0 ? "blocked" : "ready",
        created_at: at,
        updated_at: at,
      });
      add("avatars", {
        id: avatar.id,
        inventory_id: avatar.inventory,
        asset_id: avatar.asset,
        name: models[avatar.model][0],
        personality: avatarDesigns[avatar.model],
        created_at: at,
        updated_at: at,
      });
    }
  }
  for (const [ownerIndex, status, title, price] of listingSpecs) {
    const owner = workspaces[ownerIndex];
    const avatar = ownAvatar(owner);
    const listingId = id("listing", avatar.asset);
    const reviewed = !["draft", "pending"].includes(status);
    add("avatar_listings", {
      id: listingId,
      seller_id: owner.id,
      asset_id: avatar.asset,
      title,
      description:
        "RoleCue course demo listing. " + avatarDesigns[avatar.model],
      default_personality: avatarDesigns[avatar.model],
      price_coins: price,
      status,
      rights_note:
        "Classroom demonstration using an existing RoleCue VRM. Source attribution and embedded terms retained.",
      reviewed_by: reviewed ? users.admin[ownerIndex % names.length].id : null,
      reviewed_at: reviewed ? time(-38 * day) : null,
      review_note:
        status === "rejected"
          ? "Add a clearer usage description before resubmitting."
          : status === "suspended"
            ? "Temporarily hidden while the preview is reviewed."
            : null,
      created_at: time(-40 * day),
      updated_at: reviewed ? time(-38 * day) : time(-40 * day),
    });
    if (ownerIndex === 8) {
      const buyer = users.candidate[0];
      add("avatars", {
        id: id("avatar-purchase", buyer.id, avatar.asset),
        inventory_id: id("inventory", buyer.id),
        asset_id: avatar.asset,
        name: title,
        personality: avatarDesigns[avatar.model],
        created_at: time(-5 * day),
        updated_at: time(-5 * day),
      });
      transaction(
        "marketplace-purchase",
        buyer.id,
        owner.id,
        price,
        `Marketplace avatar: ${title}`,
        time(-5 * day),
        { idempotency: `mkt1:${listingId}:${price}:rolecue-demo-purchase` },
      );
    }
  }
  uploadedAvatar(add, time);
  // Each small employer bought a ready-made interviewer, so their postings have one.
  for (const [p, recruiter] of poolUsers.recruiter.entries()) {
    const [ownerIndex, , title, price] = listingSpecs[p % 2 ? 7 : 0];
    const seller = workspaces[ownerIndex];
    const source = ownAvatar(seller);
    const listingId = id("listing", source.asset);
    const at = time(-(20 + p) * day);
    add("inventories", { id: id("inventory", recruiter.id), user_id: recruiter.id, slot: 3 });
    add("avatars", {
      id: poolAvatar(recruiter),
      inventory_id: id("inventory", recruiter.id),
      asset_id: source.asset,
      name: title,
      personality: avatarDesigns[source.model],
      created_at: at,
      updated_at: at,
    });
    transaction(
      `marketplace-purchase/${recruiter.id}`,
      recruiter.id,
      seller.id,
      price,
      `Marketplace avatar: ${title}`,
      at,
      { idempotency: `mkt1:${listingId}:${price}:rolecue-demo-${poolNames[p][0]}-purchase` },
    );
  }
}

export function poolAvatar(recruiter) {
  return id("avatar-purchase", recruiter.id, "pool");
}

// A VRM 1.0 model bao.candidate brought themselves: private practice material, with the meta the upload read.
export const uploaded = {
  owner: () => users.candidate[0],
  asset: () => id("asset", users.candidate[0].id, "uploaded"),
  avatar: () => id("avatar", users.candidate[0].id, "uploaded"),
  model: 4,
};

function uploadedAvatar(add, time) {
  const owner = uploaded.owner();
  const at = time(-4 * day);
  add("avatar_assets", {
    id: uploaded.asset(),
    created_by: owner.id,
    model_path: demoModelKey(uploaded.asset()),
    status: "ready",
    source: "uploaded",
    vrm_meta: JSON.stringify({
      spec_version: "1.0",
      name: "Minh (own upload)",
      authors: [owner.name],
      copyright_information: "RoleCue course demo",
      license_url: "https://vrm.dev/licenses/1.0/",
      avatar_permission: "onlyAuthor",
      commercial_usage: "personalNonProfit",
      credit_notation: "required",
      modification: "prohibited",
      allow_redistribution: false,
      lip_sync: true,
      triangles: 61234,
      textures: 9,
      rights_confirmation: "author",
      rights_confirmed_at: at.toISOString(),
    }),
    created_at: at,
    updated_at: at,
  });
  add("avatars", {
    id: uploaded.avatar(),
    inventory_id: id("inventory", owner.id),
    asset_id: uploaded.asset(),
    name: "Minh (own upload)",
    personality: avatarDesigns[uploaded.model],
    created_at: at,
    updated_at: at,
  });
}
