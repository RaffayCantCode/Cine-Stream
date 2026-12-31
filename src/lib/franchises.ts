export interface FranchiseItem {
  id: number;
  media_type: "movie" | "tv" | "anime";
  tmdb_type?: "movie" | "tv";
  anilist_id?: number;
  id_mal?: number;
  title?: string;
  episodes?: number;
  release_date?: string;
  poster_path?: string;
  status?: string;
  tmdb_id?: number;
  tmdb_season_number?: number;
  episode_offset?: number;
  season_label?: string;
}

export interface FranchiseGroup {
  name: string;
  items: FranchiseItem[];
}

export interface FranchiseDefinition {
  id: string;
  name: string;
  overview: string;
  backdrop_path: string;
  poster_path: string;
  items?: FranchiseItem[];
  groups?: FranchiseGroup[];
}

export const FRANCHISES: FranchiseDefinition[] = [
  {
    id: "marvel",
    name: "Marvel Cinematic Universe",
    overview: "The complete chronological timeline of the Marvel Cinematic Universe, spanning from the origins of the first Avenger to the multiverse saga.",
    backdrop_path: "/6KDDoTq8Vq3HuQHULzuvPiCJbMI.jpg", // Avengers: Doomsday backdrop
    poster_path: "/yFSIUVTCvgYrpalUktulvk3Gi5Y.jpg", // Avengers Collection poster
    items: [
      { id: 241388, media_type: "tv" }, // Eyes of Wakanda
      { id: 1771, media_type: "movie" }, // Captain America: The First Avenger

      { id: 61550, media_type: "tv" }, // Agent Carter
      { id: 299537, media_type: "movie" }, // Captain Marvel
      { id: 1726, media_type: "movie" }, // Iron Man
      { id: 10138, media_type: "movie" }, // Iron Man 2
      { id: 1724, media_type: "movie" }, // The Incredible Hulk

      { id: 10195, media_type: "movie" }, // Thor
      { id: 24428, media_type: "movie" }, // The Avengers

      { id: 1403, media_type: "tv" }, // Agents of S.H.I.E.L.D.
      { id: 76338, media_type: "movie" }, // Thor: The Dark World
      { id: 68721, media_type: "movie" }, // Iron Man 3

      { id: 100402, media_type: "movie" }, // Captain America: The Winter Soldier
      { id: 118340, media_type: "movie" }, // Guardians of the Galaxy
      { id: 283995, media_type: "movie" }, // Guardians of the Galaxy Vol. 2
      { id: 232125, media_type: "tv" }, // I Am Groot
      { id: 61889, media_type: "tv" }, // Daredevil
      { id: 38472, media_type: "tv" }, // Jessica Jones
      { id: 99861, media_type: "movie" }, // Avengers: Age of Ultron
      { id: 62126, media_type: "tv" }, // Luke Cage
      { id: 102899, media_type: "movie" }, // Ant-Man
      { id: 62127, media_type: "tv" }, // Iron Fist
      { id: 271110, media_type: "movie" }, // Captain America: Civil War

      { id: 497698, media_type: "movie" }, // Black Widow
      { id: 62285, media_type: "tv" }, // The Defenders
      { id: 284052, media_type: "movie" }, // Doctor Strange
      { id: 284054, media_type: "movie" }, // Black Panther
      { id: 69088, media_type: "tv" }, // Agents of S.H.I.E.L.D.: Slingshot
      { id: 315635, media_type: "movie" }, // Spider-Man: Homecoming
      { id: 284053, media_type: "movie" }, // Thor: Ragnarok

      { id: 68716, media_type: "tv" }, // Inhumans
      { id: 67178, media_type: "tv", title: "The Punisher", poster_path: "/tM6xqRKXoloH9UchaJEyyRE9O1w.jpg" },
      { id: 67466, media_type: "tv" }, // Runaways
      { id: 66190, media_type: "tv" }, // Cloak & Dagger
      { id: 363088, media_type: "movie" }, // Ant-Man and the Wasp
      { id: 299536, media_type: "movie" }, // Avengers: Infinity War
      { id: 299534, media_type: "movie" }, // Avengers: Endgame
      { id: 84958, media_type: "tv" }, // Loki
      { id: 91363, media_type: "tv" }, // What If...?
      { id: 138505, media_type: "tv" }, // Marvel Zombies
      { id: 85271, media_type: "tv" }, // WandaVision
      { id: 533535, media_type: "movie" }, // Deadpool & Wolverine
      { id: 566525, media_type: "movie" }, // Shang-Chi and the Legend of the Ten Rings
      { id: 88396, media_type: "tv" }, // The Falcon and the Winter Soldier
      { id: 524434, media_type: "movie" }, // Eternals
      { id: 429617, media_type: "movie" }, // Spider-Man: Far From Home
      { id: 634649, media_type: "movie" }, // Spider-Man: No Way Home
      { id: 453395, media_type: "movie" }, // Doctor Strange in the Multiverse of Madness
      { id: 88329, media_type: "tv" }, // Hawkeye
      { id: 92749, media_type: "tv" }, // Moon Knight
      { id: 505642, media_type: "movie", title: "Black Panther: Wakanda Forever" },
      { id: 122226, media_type: "tv", title: "Echo" },
      { id: 92783, media_type: "tv", title: "She-Hulk: Attorney at Law" },
      { id: 92782, media_type: "tv", title: "Ms. Marvel" },
      { id: 616037, media_type: "movie", title: "Thor: Love and Thunder" },
      { id: 114471, media_type: "tv", title: "Ironheart" },
      { id: 894205, media_type: "movie", title: "Werewolf by Night" },
      { id: 774752, media_type: "movie", title: "The Guardians of the Galaxy Holiday Special" },
      { id: 640146, media_type: "movie", title: "Ant-Man and The Wasp: Quantumania" },
      { id: 447365, media_type: "movie", title: "Guardians of the Galaxy Vol. 3" },
      { id: 114472, media_type: "tv", title: "Secret Invasion" },
      { id: 609681, media_type: "movie", title: "The Marvels" },
      { id: 138501, media_type: "tv", title: "Agatha All Along", poster_path: "/mGsxKwXUjojitRv2E9qMTbxbBRd.jpg" },
      { id: 202555, media_type: "tv", title: "Daredevil: Born Again", poster_path: "/xDUoAsU8lQHOOoRkFiBuarmACDN.jpg" },
      { id: 198178, media_type: "tv", title: "Wonder Man", poster_path: "/6yy9nQlFt2l6UVWzrfhszFCaZ5C.jpg" },
      { id: 138503, media_type: "tv", title: "Your Friendly Neighborhood Spider-Man" },
      { id: 822119, media_type: "movie", title: "Captain America: Brave New World", poster_path: "/pzIddUEMWhWzfvLI3TwxUG2wGoi.jpg" },
      { id: 986056, media_type: "movie", title: "Thunderbolts*", poster_path: "/hqcexYHbiTBfDIdDWxrxPtVndBX.jpg" },
      { id: 1439930, media_type: "movie", title: "The Punisher: One Last Kill", poster_path: "/qQclTgLMDvGBuUBFGHRipxkEwWR.jpg" },
      { id: 969681, media_type: "movie", title: "Spider-Man: Brand New Day", poster_path: "/iPOn6DinuVyLY17YM9mKuPofV08.jpg" },
      { id: 617126, media_type: "movie", title: "The Fantastic Four: First Steps", poster_path: "/nf5qaSEvyYSNeFH0YhSs5EsBLX9.jpg" },
      { id: 213375, media_type: "tv", title: "VisionQuest" },
      { id: 1003596, media_type: "movie", title: "Avengers: Doomsday" }
    ],
  },
  {
    id: "star-wars",
    name: "Star Wars Saga",
    overview: "A long time ago in a galaxy far, far away... The epic Skywalker saga and surrounding stories in chronological order.",
    backdrop_path: "/zZDkgOmFMVYpGAkR9Tkxw0CRnxX.jpg", // Star Wars Collection backdrop
    poster_path: "/r8Ph5MYXL04Qzu4QBbq2KjqwtkQ.jpg", // Star Wars Collection poster
    items: [
      { id: 114479, media_type: "tv", title: "The Acolyte" },
      { id: 1893, media_type: "movie" }, // The Phantom Menace
      { id: 1894, media_type: "movie" }, // Attack of the Clones
      { id: 12180, media_type: "movie" }, // The Clone Wars (Movie)
      { id: 4194, media_type: "tv" }, // The Clone Wars (TV)
      { id: 1895, media_type: "movie" }, // Revenge of the Sith
      { id: 289219, media_type: "tv", title: "Star Wars: Maul - Shadow Lord" },
      { id: 348350, media_type: "movie" }, // Solo
      { id: 92830, media_type: "tv" }, // Obi-Wan
      { id: 83867, media_type: "tv" }, // Andor
      { id: 330459, media_type: "movie" }, // Rogue One
      { id: 11, media_type: "movie" }, // A New Hope
      { id: 1891, media_type: "movie" }, // The Empire Strikes Back
      { id: 1892, media_type: "movie" }, // Return of the Jedi
      { id: 82856, media_type: "tv" }, // The Mandalorian
      { id: 115036, media_type: "tv" }, // Book of Boba Fett
      { id: 114461, media_type: "tv", title: "Ahsoka" },
      { id: 202879, media_type: "tv", title: "Star Wars: Skeleton Crew" },
      { id: 1228710, media_type: "movie", title: "The Mandalorian and Grogu" },
      { id: 140607, media_type: "movie" }, // The Force Awakens
      { id: 181808, media_type: "movie" }, // The Last Jedi
      { id: 181812, media_type: "movie" }, // The Rise of Skywalker
    ],
  },
  {
    id: "lotr",
    name: "Lord of the Rings Saga",
    overview: "The complete journey through Middle-earth, from the Second Age to the destruction of the One Ring.",
    backdrop_path: "/2u7zbn8EudG6kLlBzUYqP8RyFU4.jpg", // Return of the King backdrop
    poster_path: "/rCzpDGLbOoPwLjy3OAm5NUPOTrC.jpg", // Return of the king poster
    items: [
      { id: 84773, media_type: "tv" }, // Rings of Power
      { id: 839033, media_type: "movie", title: "The Lord of the Rings: The War of the Rohirrim" },
      { id: 49051, media_type: "movie" }, // Hobbit 1
      { id: 57158, media_type: "movie" }, // Hobbit 2
      { id: 122917, media_type: "movie" }, // Hobbit 3
      { id: 120, media_type: "movie" }, // LOTR 1
      { id: 121, media_type: "movie" }, // LOTR 2
      { id: 122, media_type: "movie" }, // LOTR 3
    ],
  },
  {
    id: "my-hero-academia",
    name: "My Hero Academia Collection (Japanese Dub)",
    overview: "The complete journey of Izuku Midoriya and his classmates at U.A. High School as they train to become Pro Heroes in a world of Quirks.",
    backdrop_path: "https://s4.anilist.co/file/anilistcdn/media/anime/banner/21459-yeVkolGKdGUV.jpg",
    poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx21459-nYh85uj2Fuwr.jpg",
    items: [
      { id: 21459, media_type: "anime", anilist_id: 21459, tmdb_id: 65930, tmdb_season_number: 1, season_label: "Season 1", episodes: 13, title: "My Hero Academia (Season 1)", release_date: "2016-04-03", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx21459-nYh85uj2Fuwr.jpg" },
      { id: 21856, media_type: "anime", anilist_id: 21856, tmdb_id: 65930, tmdb_season_number: 2, season_label: "Season 2", episodes: 25, title: "My Hero Academia (Season 2)", release_date: "2017-03-25", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx21856-gutauxhWAwn6.png" },
      { id: 100166, media_type: "anime", anilist_id: 100166, tmdb_id: 65930, tmdb_season_number: 3, season_label: "Season 3", episodes: 25, title: "My Hero Academia (Season 3)", release_date: "2018-04-07", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx100166-jUCZYbzn2XLw.jpg" },
      { id: 104276, media_type: "anime", anilist_id: 104276, tmdb_id: 65930, tmdb_season_number: 4, season_label: "Season 4", episodes: 25, title: "My Hero Academia (Season 4)", release_date: "2019-10-12", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx104276-SnEowMvesWIE.png" },
      { id: 117193, media_type: "anime", anilist_id: 117193, tmdb_id: 65930, tmdb_season_number: 5, season_label: "Season 5", episodes: 25, title: "My Hero Academia (Season 5)", release_date: "2021-03-27", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx117193-E75BlZmDh1aB.jpg" },
      { id: 139630, media_type: "anime", anilist_id: 139630, tmdb_id: 65930, tmdb_season_number: 6, season_label: "Season 6", episodes: 25, title: "My Hero Academia (Season 6)", release_date: "2022-10-01", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx139630-3v4gxWtNZxLV.jpg" },
      { id: 163139, media_type: "anime", anilist_id: 163139, tmdb_id: 65930, tmdb_season_number: 7, season_label: "Season 7", episodes: 21, title: "My Hero Academia (Season 7)", release_date: "2024-05-04", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx163139-JchZhUFlNTWU.jpg" },
      { id: 182896, media_type: "anime", anilist_id: 182896, tmdb_id: 65930, tmdb_season_number: 8, season_label: "Final Season", episodes: 25, title: "My Hero Academia Final Season", release_date: "2025-10-04", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx182896-mvxTVHGdDB4q.jpg" },
      { id: 185736, media_type: "anime", anilist_id: 185736, tmdb_id: 280110, tmdb_season_number: 1, season_label: "Vigilantes", episodes: 13, title: "My Hero Academia: Vigilantes", release_date: "2025-04-07" },
    ]
  },
  {
    id: "godfather",
    name: "The Godfather Trilogy",
    overview: "The epic tale of the Corleone family, chronicling their rise to power and the tragic consequences of their deeply flawed American dream.",
    backdrop_path: "/tmU7GeKVybMWFButWEGl2M4GeiP.jpg", // Godfather backdrop
    poster_path: "/3bhkrj58Vtu7enYsRolD1fZdja1.jpg", // Godfather poster
    items: [
      { id: 238, media_type: "movie" }, // Godfather 1
      { id: 240, media_type: "movie" }, // Godfather 2
      { id: 242, media_type: "movie" }, // Godfather 3 (assuming 242, actually let's verify Godfather 3 ID: 242)
    ],
  },
  {
    id: "fast-furious",
    name: "The Fast Saga",
    overview: "The high-octane franchise centered on illegal street racing, heists, spies, and family.",
    backdrop_path: "/4XM8DUTQb3lhLemJC51Jx4a2EuA.jpg",
    poster_path: "/zOCnMPoUxgJK1RFPfN4PcnT16gr.jpg",
    items: [
      { id: 9799, media_type: "movie" }, // The Fast and the Furious
      { id: 584, media_type: "movie" }, // 2 Fast 2 Furious
      { id: 9615, media_type: "movie" }, // Tokyo Drift
      { id: 13804, media_type: "movie" }, // Fast & Furious
      { id: 51497, media_type: "movie" }, // Fast Five
      { id: 82992, media_type: "movie" }, // Fast & Furious 6
      { id: 168259, media_type: "movie" }, // Furious 7
      { id: 337339, media_type: "movie" }, // The Fate of the Furious
      { id: 384018, media_type: "movie" }, // Hobbs & Shaw
      { id: 385128, media_type: "movie" }, // F9
      { id: 385687, media_type: "movie" }, // Fast X
    ],
  },
  {
    id: "avatar",
    name: "Avatar (Movies)",
    overview: "James Cameron's visually stunning sci-fi epic set on the alien moon of Pandora.",
    backdrop_path: "/kJsPVzdyBrYHLomuNv5SJDXUQ2f.jpg",
    poster_path: "/t6HIqrRAclMCA60NsSmeqe9RmNV.jpg",
    items: [
      { id: 19995, media_type: "movie" }, // Avatar (19995 is the actual ID for Avatar 1)
      { id: 76600, media_type: "movie" }, // Avatar: The Way of Water
      { id: 83533, media_type: "movie" }, // Avatar: Fire and Ash
    ],
  },
  {
    id: "avatar-tla",
    name: "Avatar: The Last Airbender",
    overview: "The epic animated journey of the Avatar, mastering the elements to bring balance to the world.",
    backdrop_path: "/xUB3xFMgsHgPmdWnUWkHTJ03vHa.jpg",
    poster_path: "/yaGt4GIutpbXHsv48tWceWg6s56.jpg",
    items: [
      { id: 246, media_type: "tv" }, // Avatar: The Last Airbender (Original Animated Series)
      { id: 980431, media_type: "movie", title: "Avatar Aang: The Last Airbender" },
      { id: 33880, media_type: "tv" }, // The Legend of Korra
      { id: 82452, media_type: "tv" }, // Netflix Live Action
    ],
  },

  {
    id: "naruto",
    name: "Naruto (Japanese Dub)",
    overview: "The complete journey of Naruto Uzumaki, from a mischievous ninja student to the Seventh Hokage.",
    backdrop_path: "/5F0HVEgkgP99fEWDjPyikGt9jQi.jpg",
    poster_path: "/xppeysfvDKVx775MFuH8Z9BlpMk.jpg",
    items: [
      { id: 20, media_type: "anime", anilist_id: 20, title: "Naruto", episodes: 220, release_date: "2002-10-03", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx20-dE6UHbFFg1A5.jpg", tmdb_id: 46260, tmdb_season_number: 1, season_label: "Naruto" },
      { id: 1735, media_type: "anime", anilist_id: 1735, title: "Naruto: Shippuden", episodes: 500, release_date: "2007-02-15", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx1735-kGfVm0YqCPcu.png", tmdb_id: 31910, tmdb_season_number: 1, season_label: "Shippuden" },
      { id: 97938, media_type: "anime", anilist_id: 97938, title: "Boruto: Naruto Next Generations", episodes: 293, release_date: "2017-04-05", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx97938-BnF6M5yTaNB1.jpg", tmdb_id: 70881, tmdb_season_number: 1, season_label: "Boruto" },
    ],
  },
  {
    id: "dragon-ball",
    name: "Dragon Ball Collection (Japanese Dub)",
    overview: "The complete chronological watch order of Son Goku's journey from a child with a monkey tail to a god-like warrior defending the universe.",
    backdrop_path: "https://s4.anilist.co/file/anilistcdn/media/anime/banner/21175-bXEDZ4sk6jTJ.png",
    poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx21175-EH06qlfF8TnB.jpg",
    items: [
      { id: 223, media_type: "anime", anilist_id: 223, title: "Dragon Ball", episodes: 153, release_date: "1986-02-26", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx223-scE5uJfXqqj8.png", tmdb_id: 12609, tmdb_season_number: 1, season_label: "Dragon Ball" },
      { id: 813, media_type: "anime", anilist_id: 813, title: "Dragon Ball Z", episodes: 291, release_date: "1989-04-26", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx813-ZhnFNOeCU5dQ.png", tmdb_id: 12971, tmdb_season_number: 1, season_label: "Dragon Ball Z" },
      { id: 225, media_type: "anime", anilist_id: 225, title: "Dragon Ball GT", episodes: 64, release_date: "1996-02-07", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx225-pzkDUVy7tKxH.png", tmdb_id: 12697, tmdb_season_number: 1, season_label: "Dragon Ball GT" },
      { id: 21175, media_type: "anime", anilist_id: 21175, title: "Dragon Ball Super", episodes: 131, release_date: "2015-07-05", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx21175-EH06qlfF8TnB.jpg", tmdb_id: 62715, tmdb_season_number: 1, season_label: "Dragon Ball Super" },
      { id: 101302, media_type: "anime", tmdb_type: "movie", anilist_id: 101302, title: "Dragon Ball Super: Broly (Movie)", episodes: 1, release_date: "2018-12-14", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx101302-7L0lcwYeFQQM.jpg", tmdb_id: 503314, season_label: "Broly (Movie)" },
      { id: 133898, media_type: "anime", tmdb_type: "movie", anilist_id: 133898, title: "Dragon Ball Super: Super Hero (Movie)", episodes: 1, release_date: "2022-06-11", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx133898-KdQ7fWTG06n4.png", tmdb_id: 610150, season_label: "Super Hero (Movie)" },
      { id: 170083, media_type: "anime", anilist_id: 170083, title: "Dragon Ball Daima", episodes: 20, release_date: "2024-10-11", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx170083-GTwRrhTApcLR.png", tmdb_id: 236994, tmdb_season_number: 1, season_label: "Dragon Ball Daima" },
    ]
  },
  {
    id: "pokemon",
    name: "Pokemon Collection (Japanese dub)",
    overview: "The complete chronological journey of Ash Ketchum and Pikachu across all regions from Kanto to the Pokémon World Coronation Series.",
    backdrop_path: "https://s4.anilist.co/file/anilistcdn/media/anime/banner/112153-01RDuvgGTXjp.jpg",
    poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx112153-LK1lpFz3vlvl.png",
    items: [
      { id: 527, media_type: "anime", anilist_id: 527, title: "Pokémon: Indigo League & Orange Islands (Kanto)", episodes: 118, release_date: "1997-04-01", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/medium/b527-t6dBVJ5OVcXK.png", tmdb_id: 60572, tmdb_season_number: 1, season_label: "Kanto & Orange Islands" },
      { id: 527, media_type: "anime", anilist_id: 527, title: "Pokémon: The Johto Journeys & Master Quest", episodes: 158, release_date: "1999-10-14", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/medium/b527-t6dBVJ5OVcXK.png", tmdb_id: 60572, tmdb_season_number: 3, episode_offset: 118, season_label: "Johto" },
      { id: 1564, media_type: "anime", anilist_id: 1564, title: "Pokémon: Advanced Generation (Hoenn & Battle Frontier)", episodes: 192, release_date: "2002-11-21", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx1564-1KniCPyGiu0W.png", tmdb_id: 60572, tmdb_season_number: 6, season_label: "Advanced Generation" },
      { id: 1565, media_type: "anime", anilist_id: 1565, title: "Pokémon the Series: Diamond and Pearl (Sinnoh)", episodes: 191, release_date: "2006-09-28", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx1565-aJC0XivLqQXY.png", tmdb_id: 60572, tmdb_season_number: 10, season_label: "Diamond & Pearl" },
      { id: 9107, media_type: "anime", anilist_id: 9107, title: "Pokémon the Series: Black & White (Unova)", episodes: 142, release_date: "2010-09-23", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/medium/9107.jpg", tmdb_id: 60572, tmdb_season_number: 14, season_label: "Black & White" },
      { id: 19291, media_type: "anime", anilist_id: 19291, title: "Pokémon the Series: XY (Kalos)", episodes: 93, release_date: "2013-10-17", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx19291-jwGqfWIXPtGA.png", tmdb_id: 60572, tmdb_season_number: 17, season_label: "XY" },
      { id: 21356, media_type: "anime", anilist_id: 21356, title: "Pokémon the Series: XYZ", episodes: 47, release_date: "2015-10-29", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx21356-bHTUPdtd8xy2.jpg", tmdb_id: 60572, tmdb_season_number: 19, season_label: "XYZ" },
      { id: 97634, media_type: "anime", anilist_id: 97634, title: "Pokémon the Series: Sun & Moon (Alola)", episodes: 146, release_date: "2016-11-17", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx97634-P3p6KJiZFajv.png", tmdb_id: 60572, tmdb_season_number: 20, season_label: "Sun & Moon" },
      { id: 112153, media_type: "anime", anilist_id: 112153, title: "Pokémon Journeys: The Series (Master & Ultimate Journeys)", episodes: 136, release_date: "2019-11-17", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx112153-LK1lpFz3vlvl.png", tmdb_id: 60572, tmdb_season_number: 23, season_label: "Journeys" },
      { id: 158870, media_type: "anime", anilist_id: 158870, title: "Pokémon: Aim to Be a Pokémon Master", episodes: 11, release_date: "2023-01-13", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx158870-RJfWBtOFJ6tr.jpg", tmdb_id: 60572, tmdb_season_number: 25, episode_offset: 43, season_label: "Aim to Be a Master" },
      { id: 158871, media_type: "anime", anilist_id: 158871, title: "Pokémon Horizons: The Series", episodes: 80, release_date: "2023-04-14", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx158871-GBM9AMDfDRSu.jpg", tmdb_id: 60572, tmdb_season_number: 26, season_label: "Horizons" }
    ]
  },
  {
    id: "mission-impossible",
    name: "Mission: Impossible Franchise",
    overview: "Ethan Hunt and the IMF team embark on their most dangerous missions yet, saving the world from catastrophic threats.",
    backdrop_path: "/5jnoAA74Qwb5w6B9FMvnc20n6Ie.jpg",
    poster_path: "/AkJQpZp9WoNdj7pLYSj1L0RcMMN.jpg",
    items: [
      { id: 954, media_type: "movie" }, // Mission: Impossible
      { id: 955, media_type: "movie" }, // Mission: Impossible II
      { id: 956, media_type: "movie" }, // Mission: Impossible III
      { id: 56292, media_type: "movie" }, // Mission: Impossible - Ghost Protocol
      { id: 177677, media_type: "movie" }, // Mission: Impossible - Rogue Nation
      { id: 353081, media_type: "movie" }, // Mission: Impossible - Fallout
      { id: 575264, media_type: "movie" }, // Mission: Impossible - Dead Reckoning Part One
      { id: 575265, media_type: "movie" }, // Mission: Impossible - The Final Reckoning
    ],
  },
  {
    id: "james-bond",
    name: "James Bond Collection",
    overview: "The legendary spy film series based on Ian Fleming’s novels, following MI6 agent 007, James Bond.",
    backdrop_path: "/dOSECZImeyZldoq0ObieBE0lwie.jpg",
    poster_path: "/ofwSiqOFShhunAIYYdSMHMJQSx2.jpg",
    groups: [
      {
        name: "Daniel Craig Era",
        items: [
          { id: 36557, media_type: "movie" }, // Casino Royale
          { id: 10764, media_type: "movie" }, // Quantum of Solace
          { id: 37724, media_type: "movie" }, // Skyfall
          { id: 206647, media_type: "movie" }, // Spectre
          { id: 370172, media_type: "movie" }, // No Time to Die
        ]
      },
      {
        name: "Previous Bond Films",
        items: [
          { id: 646, media_type: "movie" }, // Dr. No
          { id: 657, media_type: "movie" }, // From Russia with Love
          { id: 658, media_type: "movie" }, // Goldfinger
          { id: 660, media_type: "movie" }, // Thunderball
          { id: 667, media_type: "movie" }, // You Only Live Twice
          { id: 668, media_type: "movie" }, // On Her Majesty's Secret Service
          { id: 681, media_type: "movie" }, // Diamonds Are Forever
          { id: 253, media_type: "movie" }, // Live and Let Die
          { id: 682, media_type: "movie" }, // The Man with the Golden Gun
          { id: 691, media_type: "movie" }, // The Spy Who Loved Me
          { id: 698, media_type: "movie" }, // Moonraker
          { id: 699, media_type: "movie" }, // For Your Eyes Only
          { id: 700, media_type: "movie" }, // Octopussy
          { id: 707, media_type: "movie" }, // A View to a Kill
          { id: 708, media_type: "movie" }, // The Living Daylights
          { id: 709, media_type: "movie" }, // Licence to Kill
          { id: 710, media_type: "movie" }, // GoldenEye
          { id: 714, media_type: "movie" }, // Tomorrow Never Dies
          { id: 36643, media_type: "movie" }, // The World Is Not Enough
          { id: 36669, media_type: "movie" }, // Die Another Day
        ]
      }
    ]
  }
,
  {
    id: "harry-potter",
    name: "Harry Potter Collection",
    overview: "The complete story of the Boy Who Lived and the Wizarding World, from Harry's years at Hogwarts to Newt Scamander's adventures.",
    backdrop_path: "/kmEsQL2vOTA0jnM28fXS45Ky8kX.jpg",
    poster_path: "/eVPs2Y0LyvTLZn6AP5Z6O2rtiGB.jpg",
    groups: [
      {
        name: "The Original Series",
        items: [
          { id: 671, media_type: "movie" },
          { id: 672, media_type: "movie" },
          { id: 673, media_type: "movie" },
          { id: 674, media_type: "movie" },
          { id: 675, media_type: "movie" },
          { id: 767, media_type: "movie" },
          { id: 12444, media_type: "movie" },
          { id: 12445, media_type: "movie" },
        ]
      },
      {
        name: "Fantastic Beasts",
        items: [
          { id: 259316, media_type: "movie" },
          { id: 338952, media_type: "movie" },
          { id: 338953, media_type: "movie" },
        ]
      }
    ]
  },
  {
    id: "bleach",
    name: "Bleach Collection (Japanese Dub)",
    overview: "High school student Ichigo Kurosaki gains Soul Reaper powers and defends humanity against evil spirits in Karakura Town and the Soul Society.",
    backdrop_path: "https://s4.anilist.co/file/anilistcdn/media/anime/banner/116674-l2YlIyJzvGSV.jpg",
    poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx116674-p3zK4PUX2Aag.jpg",
    items: [
      { id: 269, media_type: "anime", anilist_id: 269, title: "Bleach (Original Series)", episodes: 366, release_date: "2004-10-05", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx269-d2GmRkJbMopq.png", tmdb_id: 30984 },
      { id: 116674, media_type: "anime", anilist_id: 116674, title: "Bleach: Thousand-Year Blood War (Part 1)", episodes: 13, release_date: "2022-10-11", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx116674-p3zK4PUX2Aag.jpg", tmdb_id: 30984, tmdb_season_number: 2, episode_offset: 0 },
      { id: 159322, media_type: "anime", anilist_id: 159322, title: "Bleach: Thousand-Year Blood War - The Separation (Part 2)", episodes: 13, release_date: "2023-07-08", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx159322-Sp1GflRhE6Po.jpg", tmdb_id: 30984, tmdb_season_number: 2, episode_offset: 13 },
      { id: 169755, media_type: "anime", anilist_id: 169755, title: "Bleach: Thousand-Year Blood War - The Conflict (Part 3)", episodes: 13, release_date: "2024-10-05", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx169755-Rqb7MjnzdTc6.jpg", tmdb_id: 30984, tmdb_season_number: 2, episode_offset: 26 },
      { id: 185874, media_type: "anime", anilist_id: 185874, title: "Bleach: Thousand-Year Blood War - The Calamity (Part 4)", episodes: 13, release_date: "2026-07-25", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx185874-aU3e6tBT6wwA.jpg", tmdb_id: 30984, tmdb_season_number: 2, episode_offset: 39 },
    ]
  },
  {
    id: "incredibles",
    name: "The Incredibles Collection",
    overview: "The adventures of a family of former superheroes rediscovering their powers and saving the world.",
    backdrop_path: "/6oi6V1O9MJRNnfV8E9JMntmFqBD.jpg",
    poster_path: "/l7GqbzkJwowYRIXAtUz2iCPi64a.jpg",
    items: [
      { id: 9806, media_type: "movie" },
      { id: 260513, media_type: "movie" },
    ]
  },
  {
    id: "batman",
    name: "Batman Collection",
    overview: "The complete cinematic journey of Gotham's Dark Knight across different eras and actors.",
    backdrop_path: "/xyhrCEdB4XRkelfVsqXeUZ6rLHi.jpg",
    poster_path: "/ogyw5LTmL53dVxsppcy8Dlm30Fu.jpg",
    groups: [
      {
        name: "Classic Batman",
        items: [
          { id: 268, media_type: "movie" }, // Batman (1989)
          { id: 364, media_type: "movie" }, // Batman Returns
          { id: 414, media_type: "movie" }, // Batman Forever
          { id: 415, media_type: "movie" }, // Batman & Robin
        ]
      },
      {
        name: "The Dark Knight Trilogy",
        items: [
          { id: 272, media_type: "movie" }, // Batman Begins
          { id: 155, media_type: "movie" }, // The Dark Knight
          { id: 49026, media_type: "movie" }, // The Dark Knight Rises
        ]
      },
      {
        name: "The Batman",
        items: [
          { id: 414906, media_type: "movie" }, // The Batman
          { id: 194764, media_type: "tv", title: "The Penguin" },
        ]
      }
    ]
  },
  {
    id: "x-men",
    name: "X-Men Movie Collection",
    overview: "The complete cinematic timeline of mutantkind and the X-Men, arranged in official universe timeline order.",
    backdrop_path: "/tYfijzolzgoMOtegh1Y7j2Enorg.jpg",
    poster_path: "/hNEokmUke0dazoBhttFN0o3L7Xv.jpg",
    items: [
      { id: 49538, media_type: "movie", title: "X-Men: First Class (1962 Timeline)" },
      { id: 127585, media_type: "movie", title: "X-Men: Days of Future Past (1973 Timeline)" },
      { id: 2080, media_type: "movie", title: "X-Men Origins: Wolverine (1979 Timeline)" },
      { id: 246655, media_type: "movie", title: "X-Men: Apocalypse (1983 Timeline)" },
      { id: 320288, media_type: "movie", title: "Dark Phoenix (1992 Timeline)" },
      { id: 36657, media_type: "movie", title: "X-Men (2000)" },
      { id: 36658, media_type: "movie", title: "X2 (2003)" },
      { id: 36668, media_type: "movie", title: "X-Men: The Last Stand (2006)" },
      { id: 76170, media_type: "movie", title: "The Wolverine (2013)" },
      { id: 293660, media_type: "movie", title: "Deadpool (2016)" },
      { id: 340102, media_type: "movie", title: "The New Mutants (2020)" },
      { id: 383498, media_type: "movie", title: "Deadpool 2 (2018)" },
      { id: 263115, media_type: "movie", title: "Logan (2029 Timeline)" },
      { id: 533535, media_type: "movie", title: "Deadpool & Wolverine (2024)" },
    ]
  },
  {
    id: "spiderman",
    name: "Spider-Man Collection",
    overview: "The spectacular cinematic adventures of the friendly neighborhood Spider-Man.",
    backdrop_path: "/zQ8AxTPiCiS5nnwXpwTBPBHSaa5.jpg",
    poster_path: "/kjdJntyBeEvqm9w97QGBdxPptzj.jpg",
    groups: [
      {
        name: "Tobey Maguire",
        items: [
          { id: 557, media_type: "movie" }, // Spider-Man
          { id: 558, media_type: "movie" }, // Spider-Man 2
          { id: 559, media_type: "movie" }, // Spider-Man 3
        ]
      },
      {
        name: "The Amazing Spider-Man",
        items: [
          { id: 1930, media_type: "movie" }, // TASM
          { id: 102382, media_type: "movie" }, // TASM 2
        ]
      },
      {
        name: "Tom Holland (MCU)",
        items: [
          { id: 315635, media_type: "movie" }, // Homecoming
          { id: 429617, media_type: "movie" }, // Far From Home
          { id: 634649, media_type: "movie" }, // No Way Home
          { id: 969681, media_type: "movie", title: "Spider-Man: Brand New Day", poster_path: "/iPOn6DinuVyLY17YM9mKuPofV08.jpg" }, // Brand New Day
        ]
      },
      {
        name: "Spider-Verse",
        items: [
          { id: 324857, media_type: "movie" }, // Into the Spider-Verse
          { id: 569094, media_type: "movie" }, // Across the Spider-Verse
        ]
      }
    ]
  },
  {
    id: "jurassic-park",
    name: "Jurassic Park Collection",
    overview: "A thrilling saga where resurrected dinosaurs roam once again, bringing awe and terror to the modern world.",
    backdrop_path: "/njFixYzIxX8jsn6KMSEtAzi4avi.jpg",
    poster_path: "/qIm2nHXLpBBdMxi8dvfrnDkBUDh.jpg",
    groups: [
      {
        name: "Original Trilogy",
        items: [
          { id: 329, media_type: "movie" },
          { id: 330, media_type: "movie" },
          { id: 331, media_type: "movie" },
        ]
      },
      {
        name: "Jurassic World",
        items: [
          { id: 135397, media_type: "movie" },
          { id: 351286, media_type: "movie" },
          { id: 507086, media_type: "movie" },
          { id: 1234821, media_type: "movie" },
        ]
      }
    ]
  },
  {
    id: "pirates-of-the-caribbean",
    name: "Pirates of the Caribbean Collection",
    overview: "The swashbuckling adventures of Captain Jack Sparrow across the seven seas.",
    backdrop_path: "/wxgD3fB5lQ2sGJLog0rvXW049Pf.jpg",
    poster_path: "/zRBaZxS5YauLvRYjAdL4AUCwlht.jpg",
    items: [
      { id: 22, media_type: "movie" },
      { id: 58, media_type: "movie" },
      { id: 285, media_type: "movie" },
      { id: 1865, media_type: "movie" },
      { id: 166426, media_type: "movie" },
    ]
  },
  {
    id: "hunger-games",
    name: "The Hunger Games Collection",
    overview: "Katniss Everdeen's fight for survival and rebellion against the Capitol in the dystopian nation of Panem.",
    backdrop_path: "/Ipp7cegtub4t0mu7xaKLQkYoGc.jpg",
    poster_path: "/cEBNDEMGqvSvU0knEv9Wl3dk5kv.jpg",
    items: [
      { id: 70160, media_type: "movie" },
      { id: 101299, media_type: "movie" },
      { id: 131631, media_type: "movie" },
      { id: 131634, media_type: "movie" },
      { id: 695721, media_type: "movie" },
      { id: 1300968, media_type: "movie", title: "The Hunger Games: Sunrise on the Reaping" },
    ]
  },
  {
    id: "shrek",
    name: "Shrek Collection",
    overview: "The fairytale adventures of a grumpy ogre, his talking donkey, and a princess with a secret.",
    backdrop_path: "/lhsd1zCsq5UquvcNalmhuddV3tI.jpg",
    poster_path: "/qNHZMe92A7Pyl46qUH29hVOtbSK.jpg",
    groups: [
      {
        name: "Main Films",
        items: [
          { id: 808, media_type: "movie" },
          { id: 809, media_type: "movie" },
          { id: 810, media_type: "movie" },
          { id: 10192, media_type: "movie" },
        ]
      },
      {
        name: "Puss in Boots",
        items: [
          { id: 417859, media_type: "movie" },
          { id: 315162, media_type: "movie" },
        ]
      }
    ]
  },
  {
    id: "cars",
    name: "Cars Collection",
    overview: "Lightning McQueen's high-speed adventures from arrogant rookie to veteran racer.",
    backdrop_path: "/A8DqaTGwZ8iCEjWMNRsZumzfKLw.jpg",
    poster_path: "/uq3N2SFj1Y06zA6LzCQPkmBdaaE.jpg",
    items: [
      { id: 920, media_type: "movie" },
      { id: 49013, media_type: "movie" },
      { id: 260514, media_type: "movie" },
    ]
  },
  {
    id: "john-wick",
    name: "John Wick Collection",
    overview: "The legendary hitman John Wick is pulled back into the criminal underworld, taking on the world's top assassins.",
    backdrop_path: "/fSwYa5q2xRkBoOOjueLpkLf3N1m.jpg",
    poster_path: "/sm7rZZivZm2NhJDucFf3gpfFdVt.jpg",
    items: [
      { id: 245891, media_type: "movie" },
      { id: 324552, media_type: "movie" },
      { id: 458156, media_type: "movie" },
      { id: 603692, media_type: "movie" },
      { id: 541671, media_type: "movie", title: "Ballerina" },
    ]
  },
  {
    id: "godzilla",
    name: "Godzilla (MonsterVerse)",
    overview: "The epic cinematic universe pitting humanity against the titans, focusing on Godzilla and Kong.",
    backdrop_path: "/psZ5CETZoaq2VRnxk95HuxOnI5D.jpg",
    poster_path: "/inNN466SKHNjbGmpfhfsaPQNleS.jpg",
    items: [
      { id: 124905, media_type: "movie" },
      { id: 293167, media_type: "movie" },
      { id: 202411, media_type: "tv", title: "Monarch: Legacy of Monsters" },
      { id: 373571, media_type: "movie" },
      { id: 399566, media_type: "movie" },
      { id: 823464, media_type: "movie" },
    ]
  },
  {
    id: "planet-of-the-apes",
    name: "Planet of the Apes (Reboot) Collection",
    overview: "The rise of genetically enhanced apes and their conflict with humanity for the future of Earth.",
    backdrop_path: "/iMhm0g555HgQNIXAMvnlgOiW5Rz.jpg",
    poster_path: "/afGkMC4HF0YtXYNkyfCgTDLFe6m.jpg",
    items: [
      { id: 61791, media_type: "movie" },
      { id: 119450, media_type: "movie" },
      { id: 281338, media_type: "movie" },
      { id: 653346, media_type: "movie" },
    ]
  },
  {
    id: "attack-on-titan",
    name: "Attack on Titan (Japanese Dub)",
    overview: "After his hometown is destroyed and his mother is killed, young Eren Jaeger vows to cleanse the earth of the giant humanoid Titans that have brought humanity to the brink of extinction.",
    backdrop_path: "/rqbCbjB19amtOtFQbb3K2lgm2zv.jpg",
    poster_path: "/hTP1DtLGFamjfu8WqjnuQdP1n4i.jpg",
    items: [
      { id: 16498, media_type: "anime", anilist_id: 16498, episodes: 25, title: "Attack on Titan (Season 1)", release_date: "2013-04-07", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx16498-buvcRTBx4NSm.jpg", status: "FINISHED", tmdb_id: 1429, tmdb_season_number: 1, episode_offset: 0, season_label: "Season 1" },
      { id: 20958, media_type: "anime", anilist_id: 20958, episodes: 12, title: "Attack on Titan (Season 2)", release_date: "2017-04-01", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx20958-HuFJyr54Mmir.jpg", status: "FINISHED", tmdb_id: 1429, tmdb_season_number: 2, episode_offset: 0, season_label: "Season 2" },
      { id: 99147, media_type: "anime", anilist_id: 99147, episodes: 12, title: "Attack on Titan (Season 3)", release_date: "2018-07-23", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx99147-AiPDD8cwlCfi.jpg", status: "FINISHED", tmdb_id: 1429, tmdb_season_number: 3, episode_offset: 0, season_label: "Season 3" },
      { id: 104578, media_type: "anime", anilist_id: 104578, episodes: 10, title: "Attack on Titan (Season 3 Part 2)", release_date: "2019-04-29", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx104578-k61nx3LPjvgd.jpg", status: "FINISHED", tmdb_id: 1429, tmdb_season_number: 3, episode_offset: 12, season_label: "Season 3 Part 2" },
      { id: 110277, media_type: "anime", anilist_id: 110277, episodes: 16, title: "Attack on Titan (Final Season)", release_date: "2020-12-07", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx110277-sKUNXAsWMNFw.jpg", status: "FINISHED", tmdb_id: 1429, tmdb_season_number: 4, episode_offset: 0, season_label: "Final Season Part 1" },
      { id: 131681, media_type: "anime", anilist_id: 131681, episodes: 12, title: "Attack on Titan (Final Season Part 2)", release_date: "2022-01-10", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx131681-5ooUqvqNtee1.jpg", status: "FINISHED", tmdb_id: 1429, tmdb_season_number: 4, episode_offset: 16, season_label: "Final Season Part 2" },
      { id: 146984, media_type: "anime", tmdb_type: "movie", anilist_id: 146984, episodes: 1, title: "Attack on Titan (The Final Chapters Special 1)", release_date: "2023-03-04", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx146984-GXrLeT6vQqyP.jpg", status: "FINISHED", tmdb_id: 1429, tmdb_season_number: 4, episode_offset: 28, season_label: "Special 1" },
      { id: 162314, media_type: "anime", tmdb_type: "movie", anilist_id: 162314, episodes: 1, title: "Attack on Titan (The Final Chapters Special 2)", release_date: "2023-11-05", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx162314-qIWdAAFtvY8J.jpg", status: "FINISHED", tmdb_id: 1429, tmdb_season_number: 4, episode_offset: 29, season_label: "Special 2" },
    ]
  },
  {
    id: "game-of-thrones",
    name: "Game of Thrones Universe",
    overview: "The epic fantasy series based on George R.R. Martin's A Song of Ice and Fire.",
    backdrop_path: "/2OMB0ynKlyIenMJWI2Dy9IWT4c.jpg",
    poster_path: "/1XS1oqL89opfnbLl8WnZY1O1uJx.jpg",
    items: [
      { id: 1399, media_type: "tv", title: "Game of Thrones" },
      { id: 94997, media_type: "tv", title: "House of the Dragon" },
      { id: 224372, media_type: "tv", title: "A Knight of the Seven Kingdoms" },
    ]
  },
  {
    id: "demon-slayer",
    name: "Demon Slayer Collection (Japanese Dub)",
    overview: "Follow Tanjiro Kamado's journey to become a Demon Slayer and save his sister.",
    backdrop_path: "/3GQKYh6Trm8pxd2AypovoYQf4Ay.jpg",
    poster_path: "/xUfRZu2mi8jH6SzQEJGP6tjBuYj.jpg",
    items: [
      { id: 101922, media_type: "anime", anilist_id: 101922, episodes: 26, title: "Demon Slayer: Season 1", release_date: "2019-04-06", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx101922-WBsBl0ClmgYL.jpg", tmdb_id: 85937, tmdb_season_number: 1, episode_offset: 0, season_label: "Season 1" },
      { id: 112151, media_type: "anime", tmdb_type: "movie", anilist_id: 112151, episodes: 1, title: "Mugen Train (Movie)", release_date: "2020-10-16", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx112151-1qlQwPB1RrJe.png", tmdb_id: 635302, season_label: "Movie 1" },
      { id: 129874, media_type: "anime", anilist_id: 129874, episodes: 7, title: "Mugen Train Arc", release_date: "2021-10-10", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx129874-g6ZKXB94Hui1.jpg", tmdb_id: 85937, tmdb_season_number: 2, episode_offset: 0, season_label: "Season 2" },
      { id: 142329, media_type: "anime", anilist_id: 142329, episodes: 11, title: "Entertainment District Arc", release_date: "2021-12-05", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx142329-kET1PIXJv2eW.jpg", tmdb_id: 85937, tmdb_season_number: 3, episode_offset: 0, season_label: "Season 3" },
      { id: 145139, media_type: "anime", anilist_id: 145139, episodes: 11, title: "Swordsmith Village Arc", release_date: "2023-04-09", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx145139-rRimpHGWLhym.png", tmdb_id: 85937, tmdb_season_number: 4, episode_offset: 0, season_label: "Season 4" },
      { id: 166240, media_type: "anime", anilist_id: 166240, episodes: 8, title: "Hashira Training Arc", release_date: "2024-05-12", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx166240-PBV7zukIHW7V.png", tmdb_id: 85937, tmdb_season_number: 5, episode_offset: 0, season_label: "Season 5" },
      { id: 178788, media_type: "anime", tmdb_type: "movie", anilist_id: 178788, episodes: 1, title: "Infinity Castle (Movie)", release_date: "2025-07-18", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx178788-zm3gtpB9TpRt.jpg", tmdb_id: 1311031, season_label: "Movie 2" },
    ]
  },
  {
    id: "jujutsu-kaisen",
    name: "Jujutsu Kaisen Collection (Japanese Dub)",
    overview: "Yuji Itadori joins a secret organization of Jujutsu Sorcerers to eliminate a powerful Curse.",
    backdrop_path: "/lthkKBLe1rX6iThgVFg22O02sJw.jpg",
    poster_path: "/fHpKWq9ayzSk8nSwqRuaAUemRKh.jpg",
    items: [
      { id: 113415, media_type: "anime", anilist_id: 113415, title: "Jujutsu Kaisen Season 1", episodes: 24, release_date: "2020-10-03", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx113415-LHBAeoZDIsnF.jpg", tmdb_id: 95479, tmdb_season_number: 1 },
      { id: 131573, media_type: "anime", anilist_id: 131573, title: "Jujutsu Kaisen 0 (Movie)", episodes: 1, release_date: "2021-12-24", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx131573-rpl82vDEDRm6.jpg", tmdb_id: 810693 },
      { id: 145064, media_type: "anime", anilist_id: 145064, title: "Jujutsu Kaisen Season 2", episodes: 23, release_date: "2023-07-06", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx145064-hSNRJM03pvv1.jpg", tmdb_id: 95479, tmdb_season_number: 2 },
      { id: 172463, media_type: "anime", anilist_id: 172463, title: "Jujutsu Kaisen Season 3", episodes: 24, release_date: "2026-01-09", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx172463-LnXqHzt74SJL.jpg", tmdb_id: 95479, tmdb_season_number: 3 },
    ]
  },
  {
    id: "breaking-bad",
    name: "Breaking Bad Universe",
    overview: "The critically acclaimed saga of Walter White and Jimmy McGill.",
    backdrop_path: "/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
    poster_path: "/ztkUQFLlC19CCMYHW9o1zWhJRNq.jpg",
    items: [
      { id: 1396, media_type: "tv" },
      { id: 559969, media_type: "movie", title: "El Camino: A Breaking Bad Movie" },
      { id: 60059, media_type: "tv" },
    ]
  },
  {
    id: "indiana-jones",
    name: "Indiana Jones Collection",
    overview: "The globe-trotting archaeological adventures of Dr. Henry \"Indiana\" Jones Jr.",
    backdrop_path: "/zPACwR32amTNvzId9qyapCWXYDJ.jpg",
    poster_path: "/ceG9VzoRAVGwivFU403Wc3AHRys.jpg",
    items: [
      { id: 85, media_type: "movie" },
      { id: 87, media_type: "movie" },
      { id: 89, media_type: "movie" },
      { id: 217, media_type: "movie" },
      { id: 335977, media_type: "movie" },
    ]
  },
  {
    id: "transformers",
    name: "Transformers Collection",
    overview: "The war between the heroic Autobots and the evil Decepticons.",
    backdrop_path: "/iCDMBi6WLjUBnt24dNwHqqF81UL.jpg",
    poster_path: "/4N4sipl8T72tNE4earcctQa2Kw2.jpg",
    items: [
      { id: 1858, media_type: "movie" },
      { id: 8373, media_type: "movie" },
      { id: 38356, media_type: "movie" }, // Transformers: Dark of the Moon
      { id: 91314, media_type: "movie" },
      { id: 335988, media_type: "movie" },
      { id: 424783, media_type: "movie" },
      { id: 667538, media_type: "movie" },
      { id: 698687, media_type: "movie" }, // Transformers One
    ]
  },
  {
    id: "rocky",
    name: "Rocky Collection",
    overview: "The inspiring story of Philadelphia boxer Rocky Balboa.",
    backdrop_path: "/xUZ2G8MRGEljqgqLxMJItK4iHfY.jpg",
    poster_path: "/aYtBYWqCdUqcnoodWJdcTG3pFev.jpg",
    items: [
      { id: 1366, media_type: "movie" },
      { id: 1367, media_type: "movie" },
      { id: 1371, media_type: "movie" },
      { id: 1374, media_type: "movie" },
      { id: 1375, media_type: "movie" },
      { id: 1246, media_type: "movie" },
    ]
  },
  {
    id: "creed",
    name: "Creed Collection",
    overview: "Adonis Creed's journey to forge his own legacy in the boxing world.",
    backdrop_path: "/kODNw6GJNdgldUMEhKPlCw8wQCr.jpg",
    poster_path: "/1BfTsk5VWuw8FCocAhCyqnRbEzq.jpg",
    items: [
      { id: 312221, media_type: "movie" },
      { id: 480530, media_type: "movie" },
      { id: 677179, media_type: "movie" },
    ]
  },
  {
    id: "kung-fu-panda",
    name: "Kung Fu Panda Collection",
    overview: "The adventures of Po, the clumsiest panda who must fulfill an ancient prophecy.",
    backdrop_path: "/qdthf9WrRDSaIkGVQGhhJ9pz1hn.jpg",
    poster_path: "/wWt4JYXTg5Wr3xBW2phBrMKgp3x.jpg",
    items: [
      { id: 9502, media_type: "movie" },
      { id: 49444, media_type: "movie" },
      { id: 140300, media_type: "movie" },
      { id: 1011985, media_type: "movie" },
    ]
  },
  {
    id: "how-to-train-your-dragon",
    name: "How to Train Your Dragon Collection",
    overview: "Hiccup and Toothless unite vikings and dragons in an epic adventure.",
    backdrop_path: "/59vDC1BuEQvti24OMr0ZvtAK6R1.jpg",
    poster_path: "/ygGmAO60t8GyqUo9xYeYxSZAR3b.jpg",
    items: [
      { id: 10191, media_type: "movie" },
      { id: 82702, media_type: "movie" },
      { id: 166428, media_type: "movie" },
      { id: 1087192, media_type: "movie", title: "How to Train Your Dragon (2025)" },
    ]
  },
  {
    id: "ice-age",
    name: "Ice Age Collection",
    overview: "A misfit herd of prehistoric animals go on hilarious adventures.",
    backdrop_path: "/8pwIhymsxfAVjrAE7syDjQULn37.jpg",
    poster_path: "/gLhHHZUzeseRXShoDyC4VqLgsNv.jpg",
    items: [
      { id: 425, media_type: "movie" },
      { id: 950, media_type: "movie" },
      { id: 8355, media_type: "movie" },
      { id: 57800, media_type: "movie" },
      { id: 278154, media_type: "movie" },
      { id: 774825, media_type: "movie", title: "The Ice Age Adventures of Buck Wild" },
    ]
  },
  {
    id: "despicable-me",
    name: "Despicable Me Collection",
    overview: "The story of Gru, his adopted daughters, and the mischievous Minions.",
    backdrop_path: "/2XSeKDmIa2KxaiJy4J9e8FrIZhk.jpg",
    poster_path: "/b1BT309QWjtFUlJPLmXmrcHOWEL.jpg",
    items: [
      { id: 20352, media_type: "movie" },
      { id: 93456, media_type: "movie" },
      { id: 324852, media_type: "movie" },
      { id: 519182, media_type: "movie" },
    ]
  },
  {
    id: "minions",
    name: "Minions Collection",
    overview: "The prequel adventures of the yellow, gibberish-speaking Minions.",
    backdrop_path: "/wKrxeY6lbu7KFBsWVcMH6M8avwr.jpg",
    poster_path: "/dr02BdCNAUPVU07aOodwPYv6HCf.jpg",
    items: [
      { id: 211672, media_type: "movie" },
      { id: 438148, media_type: "movie" },
      { id: 1315772, media_type: "movie", title: "Minions & Monsters" },
    ]
  },
  {
    id: "toy-story",
    name: "Toy Story Collection",
    overview: "The adventures of Woody, Buzz Lightyear, and their toy friends as they navigate the challenges of growing up.",
    backdrop_path: "/3Rfvhy1Nl6sSGJwyjb0QiZzZYlB.jpg",
    poster_path: "/uXDfjJbdP4ijW5hWSBrPrlKpxab.jpg",
    items: [
      { id: 862, media_type: "movie", title: "Toy Story" },
      { id: 863, media_type: "movie", title: "Toy Story 2" },
      { id: 10193, media_type: "movie", title: "Toy Story 3" },
      { id: 301528, media_type: "movie", title: "Toy Story 4" },
      { id: 1084244, media_type: "movie", title: "Toy Story 5" },
    ]
  },
  {
    id: "dune",
    name: "Dune Collection",
    overview: "The epic saga of Paul Atreides and the desert planet of Arrakis.",
    backdrop_path: "/zRKQW58MBEY078AxkHxEJzUskCl.jpg",
    poster_path: "/gDzOcq0pfeCeqMBwKIJlSmQpjkZ.jpg",
    items: [
      { id: 90228, media_type: "tv", title: "Dune: Prophecy" },
      { id: 438631, media_type: "movie", title: "Dune: Part One" },
      { id: 693134, media_type: "movie", title: "Dune: Part Two" },
      { id: 1170608, media_type: "movie", title: "Dune: Part Three" },
    ]
  },
  {
    id: "jojo",
    name: "JoJo's Bizarre Adventure (Japanese Dub)",
    overview: "The multi-generational saga of the Joestar family, who are possessed with intense psychic strength, and the adventures each member encounters.",
    backdrop_path: "/mLKN1dsimKPiXCZ48KED0X8a02t.jpg",
    poster_path: "/ogAWwbh3frWtiTyyXrZaVFtqCgp.jpg",
    items: [
      { id: 14719, media_type: "anime", anilist_id: 14719, title: "Phantom Blood & Battle Tendency (Part 1 & 2)", episodes: 26, poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx14719-VT5dRzTBSZ0w.jpg", tmdb_id: 45790, tmdb_season_number: 1, episode_offset: 0, release_date: "2012-10-06" },
      { id: 20474, media_type: "anime", anilist_id: 20474, title: "Stardust Crusaders (Part 3)", episodes: 24, poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx20474-xuqem5GBlBtb.jpg", tmdb_id: 45790, tmdb_season_number: 2, episode_offset: 0, release_date: "2014-04-05" },
      { id: 20799, media_type: "anime", anilist_id: 20799, title: "Stardust Crusaders - Battle in Egypt", episodes: 24, poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx20799-S1eyqBDlx51E.jpg", tmdb_id: 45790, tmdb_season_number: 2, episode_offset: 24, release_date: "2015-01-10" },
      { id: 21450, media_type: "anime", anilist_id: 21450, title: "Diamond is Unbreakable (Part 4)", episodes: 39, poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx21450-D7XFwEQjZ5GA.jpg", tmdb_id: 45790, tmdb_season_number: 3, episode_offset: 0, release_date: "2016-04-02" },
      { id: 102883, media_type: "anime", anilist_id: 102883, title: "Golden Wind (Part 5)", episodes: 39, poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx102883-S9KzdMJhDswJ.png", tmdb_id: 45790, tmdb_season_number: 4, episode_offset: 0, release_date: "2018-10-06" },
      { id: 131942, media_type: "anime", anilist_id: 131942, title: "Stone Ocean (Part 6)", episodes: 38, poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx131942-rermlZ9lplHX.png", tmdb_id: 45790, tmdb_season_number: 5, episode_offset: 0, release_date: "2021-12-01" },
      { id: 190327, media_type: "anime", anilist_id: 190327, title: "Steel Ball Run - 1st STAGE (Part 7)", episodes: 1, poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx190327-cGC3efBM2e55.jpg", tmdb_id: 45790, tmdb_season_number: 6, episode_offset: 0, release_date: "2026-03-19" },
      { id: 210482, media_type: "anime", anilist_id: 210482, title: "Steel Ball Run - 2nd & 3rd STAGE (Part 7)", episodes: 11, status: "RELEASING", poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx210482-eW9yabU2Y59K.jpg", tmdb_id: 45790, tmdb_season_number: 6, episode_offset: 1, release_date: "2026-09-25" },
    ]
  },
  {
    id: "fate-series",
    name: "Fate Anime Series (Japanese Dub)",
    overview: "The epic Fate universe, exploring the Holy Grail Wars where mages summon heroic spirits from history to battle for their deepest wishes. Listed in chronological watch order.",
    backdrop_path: "/b2mskN6F9kUolFc8mTBiEJwfXLC.jpg",
    poster_path: "/x7nYPOveHhINREhTtwBHot9ersB.jpg",
    items: [
      { id: 10087, media_type: "anime", anilist_id: 10087, title: "Fate/Zero (Season 1)", episodes: 13, poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx10087-M4Hd9qrHGrXk.png", tmdb_id: 45845, tmdb_season_number: 1, release_date: "2011-10-02" },
      { id: 11741, media_type: "anime", anilist_id: 11741, title: "Fate/Zero (Season 2)", episodes: 12, poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx11741-oEy1fJHYm2zJ.jpg", tmdb_id: 45845, tmdb_season_number: 2, release_date: "2012-04-08" },
      { id: 356, media_type: "anime", anilist_id: 356, title: "Fate/stay night (2006)", episodes: 24, poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx356-mTpMvtillumS.png", tmdb_id: 37858, release_date: "2006-01-07" },
      { id: 19603, media_type: "anime", anilist_id: 19603, title: "Unlimited Blade Works (Season 1)", episodes: 12, poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx19603-ycT0pyEgDVQu.jpg", tmdb_id: 61415, tmdb_season_number: 1, release_date: "2014-10-05" },
      { id: 20792, media_type: "anime", anilist_id: 20792, title: "Unlimited Blade Works (Season 2)", episodes: 13, poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx20792-Q53sZsUAh5FF.jpg", tmdb_id: 61415, tmdb_season_number: 2, release_date: "2015-04-05" },
      { id: 20791, media_type: "anime", tmdb_type: "movie", anilist_id: 20791, title: "Heaven's Feel I. presage flower", episodes: 1, poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx20791-yPCX5GJuMH2k.png", tmdb_id: 283984, release_date: "2017-10-14" },
      { id: 21718, media_type: "anime", tmdb_type: "movie", anilist_id: 21718, title: "Heaven's Feel II. lost butterfly", episodes: 1, poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx21718-Hjj26Sapx1bd.jpg", tmdb_id: 390634, release_date: "2019-01-12" },
      { id: 21719, media_type: "anime", tmdb_type: "movie", anilist_id: 21719, title: "Heaven's Feel III. spring song", episodes: 1, poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx21719-MSdTlkno0Z0u.jpg", tmdb_id: 390635, release_date: "2020-08-15" },
      { id: 98035, media_type: "anime", anilist_id: 98035, title: "Fate/Apocrypha", episodes: 25, poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx98035-rdkjeqUUsG2j.jpg", tmdb_id: 72304, release_date: "2017-07-02" },
      { id: 103275, media_type: "anime", anilist_id: 103275, title: "Fate/Grand Order: Babylonia", episodes: 21, poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx103275-SN0wwshS3tWA.jpg", tmdb_id: 90677, release_date: "2019-10-05" },
      { id: 154966, media_type: "anime", anilist_id: 154966, title: "Fate/strange Fake: Whispers of Dawn", episodes: 1, poster_path: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx154966-eQRCmSrCh96j.png", tmdb_id: 229858, release_date: "2023-07-02" },
      { id: 166617, media_type: "anime", anilist_id: 166617, title: "Fate/strange Fake (TV Series)", episodes: 13, tmdb_id: 229858, tmdb_season_number: 1, release_date: "2026-01-03" },
    ]
  },
  {
    id: "the-matrix",
    name: "The Matrix Collection",
    overview: "Welcome to the Desert of the Real. The groundbreaking sci-fi franchise that challenged our perception of reality.",
    backdrop_path: "/bRm2DEgUiYciDw3myHuYFInD7la.jpg",
    poster_path: "/bV9qTVHTVf0gkW0j7p7M0ILD4pG.jpg",
    items: [
      { id: 603, media_type: "movie", title: "The Matrix" },
      { id: 604, media_type: "movie", title: "The Matrix Reloaded" },
      { id: 605, media_type: "movie", title: "The Matrix Revolutions" },
      { id: 624860, media_type: "movie", title: "The Matrix Resurrections" }
    ]
  },
  {
    id: "twilight-saga",
    name: "The Twilight Saga",
    overview: "The epic romance of a teenage girl and a vampire, based on the bestselling novels by Stephenie Meyer.",
    backdrop_path: "/3be0BffeZTyMbj4Ndzo6Y877SBQ.jpg",
    poster_path: "/3PlBwwizkPDZITeIPUlXQCejeQD.jpg",
    items: [
      { id: 8966, media_type: "movie", title: "Twilight" },
      { id: 18239, media_type: "movie", title: "The Twilight Saga: New Moon" },
      { id: 24021, media_type: "movie", title: "The Twilight Saga: Eclipse" },
      { id: 50619, media_type: "movie", title: "The Twilight Saga: Breaking Dawn - Part 1" },
      { id: 50620, media_type: "movie", title: "The Twilight Saga: Breaking Dawn - Part 2" }
    ]
  }
];

const ANIME_FRANCHISE_ALIASES: Record<string, string[]> = {
  "attack-on-titan": ["attack on titan", "shingeki no kyojin"],
  "demon-slayer": ["demon slayer", "kimetsu no yaiba"],
  "my-hero-academia": ["my hero academia", "boku no hero academia"],
  "jujutsu-kaisen": ["jujutsu kaisen"],
  "naruto": ["naruto", "boruto"],
  "dragon-ball": ["dragon ball", "dragonball", "dragon ball daima"],
  "bleach": ["bleach", "sennen kessen", "thousand-year blood war"],
  "pokemon": ["pokemon", "pokémon", "pocket monsters"],
  "fate-series": [
    "fate/zero",
    "fate/stay night",
    "fate/apocrypha",
    "fate/grand order",
    "fate/strange fake",
    "fate zero",
    "fate stay night",
    "unlimited blade works",
    "heaven's feel",
  ],
  "jojo": [
    "jojo's bizarre adventure",
    "jojos bizarre adventure",
    "stardust crusaders",
    "diamond is unbreakable",
    "golden wind",
    "stone ocean",
    "phantom blood",
    "steel ball run",
  ],
};

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeFranchiseMatchTitle(raw: string): string {
  return (raw || "")
    .toLowerCase()
    .replace(/\s*\([^)]*\)\s*/g, " ")
    .replace(/\s*(?:season|part|cour|arc|\d+(?:st|nd|rd|th)\s+season|the\s+final|final\s+season).*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function titleMatchesFranchiseAlias(cleanTitle: string, alias: string): boolean {
  if (!cleanTitle || cleanTitle.length < 4 || !alias || alias.length < 4) return false;
  if (cleanTitle === alias) return true;
  // Whole-word prefix or exact phrase boundary match — NEVER `alias.includes(cleanTitle)`!
  if (
    cleanTitle.startsWith(`${alias} `) ||
    cleanTitle.startsWith(`${alias}:`) ||
    cleanTitle.startsWith(`${alias}-`) ||
    cleanTitle.startsWith(`${alias}/`)
  ) {
    return true;
  }
  const re = new RegExp(`(?:^|[\\s:\\-–—/])${escapeRegExp(alias)}(?:$|[\\s:\\-–—/])`, "i");
  return re.test(cleanTitle);
}

export function getFranchiseAnimeItem(idOrTmdbId: number | string): FranchiseItem | null {
  if (!idOrTmdbId) return null;
  const rawStr = String(idOrTmdbId).trim();
  const isExplicitTmdb = rawStr.startsWith("tmdb-");
  const numId = typeof idOrTmdbId === "number"
    ? idOrTmdbId
    : parseInt(rawStr.replace(/^tmdb-/, "").split("-")[0], 10);
  if (isNaN(numId) || numId <= 0) return null;

  // 1. Match by exact AniList / item ID first so shared tmdb_id on Season 1 never hijacks another ID
  if (!isExplicitTmdb) {
    for (const franchise of FRANCHISES) {
      const item = (franchise.items || []).find(
        i => i.media_type === "anime" && (i.anilist_id === numId || i.id === numId)
      );
      if (item) return item;
    }
  }

  // 2. Fallback: match by tmdb_id ONLY when explicitly prefixed with "tmdb-"
  if (isExplicitTmdb) {
    for (const franchise of FRANCHISES) {
      const item = (franchise.items || []).find(
        i => i.media_type === "anime" && i.tmdb_id === numId
      );
      if (item) return item;
    }
  }
  return null;
}

function parseSeasonNumber(title: string): number | null {
  const lower = (title || "").toLowerCase();
  const m = lower.match(/season\s*([0-9]+)/);
  if (m) return parseInt(m[1], 10);
  const ordinals: Record<string, number> = {
    "second": 2, "2nd": 2, "third": 3, "3rd": 3,
    "fourth": 4, "4th": 4, "fifth": 5, "5th": 5,
    "final season": 4,
  };
  for (const [k, v] of Object.entries(ordinals)) if (lower.includes(k)) return v;
  const endNum = lower.match(/\s+([2-9])$/);
  if (endNum) return parseInt(endNum[1], 10);
  return null;
}

export function getCuratedAnimeFranchiseNodes(
  anilistId: number,
  title?: string,
  malIdByAnilistId?: Map<number, number>
): any[] | null {
  const cleanTitle = normalizeFranchiseMatchTitle(title || "");

  for (const franchise of FRANCHISES) {
    const animeItems = (franchise.items || []).filter(
      (i) => i.media_type === "anime" && (i.anilist_id || i.id)
    );
    if (animeItems.length <= 1) continue;

    // Require exact AniList/item ID match (never collide AniList ID with tmdb_id!)
    const matchesId =
      anilistId > 0 &&
      animeItems.some((i) => i.anilist_id === anilistId || i.id === anilistId);

    const aliases = ANIME_FRANCHISE_ALIASES[franchise.id] || [];
    const matchesTitle =
      !matchesId &&
      cleanTitle.length >= 4 &&
      aliases.some((alias) => titleMatchesFranchiseAlias(cleanTitle, alias));

    if (matchesId || matchesTitle) {
      const seenIds = new Set<string>();
      return animeItems.map((item, idx) => {
        let poster = item.poster_path || franchise.poster_path || null;
        if (poster && poster.startsWith("/")) {
          poster = `https://image.tmdb.org/t/p/w500${poster}`;
        }
        const itemTitleLower = (item.title || "").toLowerCase();
        const isMovie = item.tmdb_type === "movie" || itemTitleLower.includes("(movie)");
        const isSpecial = itemTitleLower.includes("special") && !isMovie;
        const format = isMovie ? "MOVIE" : isSpecial ? "SPECIAL" : "TV";

        const baseId = item.anilist_id || item.id;
        let uniqueId: string | number = baseId;
        if (seenIds.has(String(baseId)) && item.tmdb_season_number) {
          uniqueId = `${baseId}-s${item.tmdb_season_number}`;
        } else if (seenIds.has(String(baseId))) {
          uniqueId = `${baseId}-${idx}`;
        }
        seenIds.add(String(uniqueId));

        const resolvedMalId =
          item.id_mal ??
          (malIdByAnilistId && baseId ? malIdByAnilistId.get(Number(baseId)) ?? null : null);

        return {
          id: uniqueId,
          anilistId: item.anilist_id || item.id,
          curated: true,
          idMal: resolvedMalId,
          title: item.title || franchise.name,
          episodes: item.episodes || (isMovie || isSpecial ? 1 : null),
          totalEpisodes: item.episodes || (isMovie || isSpecial ? 1 : null),
          season: null,
          seasonYear: item.release_date ? parseInt(item.release_date.substring(0, 4), 10) : null,
          format,
          status: item.status || "FINISHED",
          tmdbId: item.tmdb_id || null,
          tmdbSeasonNumber:
            item.tmdb_season_number !== undefined
              ? item.tmdb_season_number
              : !isMovie && !isSpecial
              ? parseSeasonNumber(item.title || "") ?? null
              : null,
          episodeOffset: item.episode_offset || 0,
          seasonLabel: item.season_label || null,
          coverImage: poster,
          bannerImage: franchise.backdrop_path?.startsWith("/")
            ? `https://image.tmdb.org/t/p/original${franchise.backdrop_path}`
            : franchise.backdrop_path,
        };
      });
    }
  }
  return null;
}
