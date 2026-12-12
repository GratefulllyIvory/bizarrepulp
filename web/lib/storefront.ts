export type StoreShot = { src: string; caption: string };

export type StorePage = {
  title: string;
  developer: string;
  headline: string;
  about: string;
  tags: string[];
  capsule: string;
  shots: StoreShot[];
  video: string | null;
};

const VOTEA: StorePage = {
  title: "Vengeance of the Evermore Assassins",
  developer: "Ivory",
  headline: "A numbered Windows key for a hand-painted assassin.",
  about:
    "Layla works the wards and the street. This Windows Desktop export of the Godot 4.6 project is the package the key names. The pin is local to this machine. Holding a key is what unlocks the exe and the pck, and the download is checked against the hash on the press.",
  tags: ["Action", "Indie", "Single-player", "Windows"],
  capsule: "/games/votea/capsule.jpg",
  shots: [
    { src: "/games/votea/capsule.jpg", caption: "Key art" },
    { src: "/games/votea/comic.jpg", caption: "Opening comic" },
    { src: "/games/votea/roof.jpg", caption: "Hospital roof" },
    { src: "/games/votea/ward.jpg", caption: "The ward" },
    { src: "/games/votea/den.jpg", caption: "Assassin's den" },
    { src: "/games/votea/map.jpg", caption: "Map of Lossland" },
  ],
  video: "/games/votea/preview.mp4",
};

export function storefrontFor(title: string): StorePage | null {
  const key = title.toLowerCase();
  if (key.includes("vengeance") || key.includes("evermore")) return VOTEA;
  return null;
}

export function artFor(title: string, fallback: string | null): string | null {
  return storefrontFor(title)?.capsule ?? fallback;
}
