use types.{Game}

pub type Sale {
  seller: Int,
  royalty: Int,
  platform: Int,
}

/// When two of the three payees are the same key, that key is paid once.
/// A primary sale sets the royalty rate to 0 because the seller is the owner.
pub fn sale_amounts(
  seller: ByteArray,
  owner: ByteArray,
  royalty_pkh: ByteArray,
  platform_pkh: ByteArray,
  price: Int,
  royalty_bps: Int,
  fee_bps: Int,
) -> Sale {
  expect price > 0 && royalty_bps >= 0 && fee_bps >= 0
  let rate = if seller == owner { 0 } else { royalty_bps }
  let royalty = price * rate / 10_000
  let fee = price * fee_bps / 10_000
  expect royalty + fee < price
  let rest = price - royalty - fee
  Sale {
    seller: rest + same(seller, royalty_pkh, royalty) + same(seller, platform_pkh, fee),
    royalty: if royalty_pkh == seller { 0 } else { royalty + same(royalty_pkh, platform_pkh, fee) },
    platform: if platform_pkh == seller || platform_pkh == royalty_pkh { 0 } else { fee },
  }
}

pub fn edition_open(game: Game) -> Bool {
  !game.delisted
}

pub fn buyer_allowed(buyer: ByteArray, payee: ByteArray) -> Bool {
  buyer != payee
}

fn same(left: ByteArray, right: ByteArray, amount: Int) -> Int {
  if left == right { amount } else { 0 }
}

fn sample_game(delisted: Bool) -> Game {
  Game {
    owner: #"aa",
    content_hash: #"bb",
    meta: #"cc",
    max_copies: 1,
    minted: 0,
    royalty_bps: 500,
    allow_ada: True,
    allow_pulp: False,
    royalty_pkh: #"aa",
    mint_price: 6,
    tags: 0,
    adult: False,
    delisted,
  }
}

test primary_sale_with_the_same_royalty_key_succeeds() {
  let seller = #"aa"
  let amounts = sale_amounts(seller, seller, seller, #"bb", 10_000, 500, 100)
  amounts.seller == 9_900 && amounts.royalty == 0 && amounts.platform == 100 && amounts.seller + amounts.royalty + amounts.platform == 10_000
}

test secondary_sale_pays_a_shared_royalty_key_once() {
  let seller = #"aa"
  let amounts = sale_amounts(seller, #"cc", seller, #"bb", 10_000, 500, 100)
  amounts.seller == 9_900 && amounts.royalty == 0 && amounts.platform == 100
}

test delisted_game_is_closed() {
  !edition_open(sample_game(True)) && edition_open(sample_game(False))
}

test buyer_cannot_be_the_purchasable_payee() {
  !buyer_allowed(#"aa", #"aa") && buyer_allowed(#"aa", #"bb")
}
