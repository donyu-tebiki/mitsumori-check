// 見積もりの妥当性チェック —— 判定の本体(画面に依存しない純粋な関数だけを置く)
// 目安の値と出典は tools/estimate-check/00_目安の出典.md から転記する。ここ以外に数値を置かない。
(function (root) {
  "use strict";

  var BENCH = {
    phase: {
      // 工程の比率(総額に占める割合)。lo を下回ったら「確かめる」。ref は画面に出す目安の言い方
      req:  { lo: 0.05, ref: "公開データでは全体の約10%", label: "要件定義", src: 1 },
      test: { lo: 0.15, ref: "公開データから換算すると総額の約3割", label: "テスト", src: 1 },
      pm:   { lo: 0.05, ref: "研究では全体の約7〜9%、業界記事では10〜20%", label: "プロジェクト管理", src: 2 }
    },
    lump: { warn: 0.10, strong: 0.30, src: 0 },          // 「一式」の割合
    rate: { lo: 50, hi: 200, src: 3 },                    // 人月単価(万円)
    maint: { lo: 0.05, hi: 0.20, src: 4 },                // 保守の年額 ÷ 総額
    stage: {                                              // 見積もりのぶれ幅(倍率)
      concept:  { lo: 0.25, hi: 4.0, label: "構想・概算", src: 5 },
      proposal: { lo: 0.5,  hi: 2.0, label: "提案書への回答", src: 5 },
      defined:  { lo: 0.67, hi: 1.5, label: "要件定義が終わった後", src: 5 }
    },
    // 単位の取り違えとみなす線
    unit: { totalMax: 100000, rateMin: 10 }               // 総額10億円超/1人月10万円未満
  };

  var SOURCES = [
    "公的な調査が見つからないため、本ツールの運営者の実務の目安です(2026年10月)。",
    "IPA「ソフトウェア開発データ白書2018-2019」の工程別工数比率(要件定義10%・開発全般90%。開発全般のうち結合テスト(部品をつないだテスト)20%・総合テスト(全体のテスト)13%)。数値を引用した解説記事で確認した値で、原本と、中央値か平均かは確かめられていません。IPA にデータを提供した開発会社(大手が中心とされます)のプロジェクトの集計なので、小規模な案件では比率が変わることがあります。また工数の比率なので、金額の比率とは一致しないことがあります。",
    "日本電気1社の292件を分析した研究(SQiP 2018)で、管理の工数は全体の約7〜9%(解説記事で確認。論文の原本は未確認)。業界記事2件では10〜20%(記事に調査の出典は書かれていません)。",
    "業界記事3件(2025〜2026年・開発会社やマッチングサイト)の幅。プログラマー50〜90万円、SE60〜160万円、PM70〜200万円。各記事に調査の出典は書かれておらず、地域や会社の規模でも変わります。",
    "開発会社などの記事11件(多くは2025〜2026年。うち8件は検索結果の抜粋で確認)で開発費の年5〜30%、多くは10〜20%。各記事に調査の出典は書かれていません。JUAS(会員の大企業が中心とされます)の調査でスクラッチ開発の保守を7.8%とする転記もありますが、何に対する割合かは確かめられていません。",
    "S. McConnell『Software Estimation』(2006)の「不確実性のコーン」(元は B. Boehm 1981)。構想段階0.25〜4倍、作るものの範囲が決まった段階0.5〜2倍、要件が確定した段階0.67〜1.5倍。構想段階の4倍は解説記事の引用で確認しました。ほかは書籍の値で、原文は未確認です。実測ではなく経験に基づく値とされています。"
  ];

  var NOTE = {
    note8:  { url: "https://note.com/donyu_tebiki/n/n5e4980fdd992", text: "見積もりが妥当か、1社分しか無いとき(本文は無料)", id: "res-note8" },
    note6:  { url: "https://note.com/donyu_tebiki/n/n36498e035fb1", text: "見積もりが「一式」で内訳を出してくれないとき(無料)", id: "res-note6" },
    note16: { url: "https://note.com/donyu_tebiki/n/nd81338783ec5", text: "契約の前に手元に残す1枚 —— 見積もりの前提の「数」の一覧(本文は無料)", id: "res-note16" },
    set3:   { url: "https://note.com/donyu_tebiki/n/ndfa9d01b7a0a", text: "RFP・提案評価・要件定義レビューの3点セット(有料)", id: "res-set3" },
    rfp:    { url: "https://note.com/donyu_tebiki/n/nf4d67e9caf37", text: "RFP雛形＋書き方ガイド(見積もりの前提をそろえて出す・有料)", id: "res-rfp" },
    req:    { url: "https://note.com/donyu_tebiki/n/nb8c84e15b913", text: "要件定義レビュー＆合意チェックリスト(有料)", id: "res-req" }
  };

  var PART_KEYS = ["req", "design", "build", "test", "migr", "pm", "lump"];

  // 入力の文字列を数値に直す。{ value: number|null, error: null|"format"|"negative" }
  // kind: "money"(万円・円・¥ を外す)/"mm"(人月を外す)
  function parseNum(raw, kind) {
    var s = String(raw == null ? "" : raw)
      .replace(/[０-９．－]/g, function (c) { return c === "－" ? "-" : String.fromCharCode(c.charCodeAt(0) - 0xFEE0); })
      .replace(/[\s　]/g, "")
      .replace(kind === "mm" ? /人月$/ : /^[¥￥]/, "")
      .replace(kind === "mm" ? /^$/ : /(万円|円|万)$/, "");
    if (s === "") return { value: null, error: null };
    // カンマは3桁区切りのときだけ認める(「1,5」を15と読まない)
    if (/[,，]/.test(s)) {
      if (!/^-?\d{1,3}([,，]\d{3})+(\.\d+)?$/.test(s)) return { value: null, error: "format" };
      s = s.replace(/[,，]/g, "");
    }
    if (/^-/.test(s)) return { value: null, error: /^-\d+(\.\d+)?$/.test(s) ? "negative" : "format" };
    if (!/^\d+(\.\d+)?$/.test(s)) return { value: null, error: "format" };
    var v = parseFloat(s);
    if (!isFinite(v)) return { value: null, error: "format" };
    return { value: v, error: null };
  }

  function round1(x) { var r = Math.round(x * 10) / 10; return r === 0 ? 0 : r; }
  function pct(x) { return round1(x * 100).toFixed(1) + "%"; }
  function man(x) { return round1(x).toLocaleString("ja-JP") + "万円"; }

  function card(kind, title, finding, ask, src, link) {
    return { kind: kind, title: title, finding: finding, ask: ask || null, src: src == null ? null : src, link: link || null };
  }

  // input: { stage, total, mm, maint, parts: { req, design, ... } }(数値か null)
  // 戻り値: { error } か { cards, warnCount, asks }
  function evaluate(input) {
    var total = input.total, mm = input.mm, maint = input.maint, p = input.parts || {};
    if (total == null || total <= 0) return { error: { field: "total", message: "見積もりの総額を入れてください。" } };
    if (total > BENCH.unit.totalMax) {
      return { error: { field: "total", message: "総額が " + man(total) + "(" + Math.round(total / 10000).toLocaleString("ja-JP") + "億円)になっています。円のまま入れていませんか。万円で入れてください(1,200万円なら 1200)。" } };
    }
    if (mm != null && mm > 0 && total / mm < BENCH.unit.rateMin) {
      return { error: { field: "mm", message: "1人月あたり " + man(total / mm) + " になります。人日のまま入れていませんか。人日なら 20 で割って人月にしてください。" } };
    }

    var big = PART_KEYS.filter(function (k) { return p[k] != null && p[k] > total; })[0];
    if (big) return { error: { field: big, message: "工程の金額(" + man(p[big]) + ")が総額を超えています。円のまま入れていませんか。万円で入れてください。" } };

    var cards = [];
    var filled = PART_KEYS.filter(function (k) { return p[k] != null; });
    var sum = filled.reduce(function (a, k) { return a + p[k]; }, 0);
    var onlyLump = filled.length === 1 && filled[0] === "lump";

    // 0. 内訳の合計と総額(入力の漏れかもしれないので、聞き方の例は出さない)
    if (filled.length && Math.abs(sum - total) / total > 0.02) {
      cards.push(card("na",
        sum < total ? "入れた内訳の合計は、総額の " + pct(sum / total) + " です" : "入れた内訳の合計が、総額を " + man(sum - total) + " 上回っています",
        sum < total
          ? "残りの " + man(total - sum) + " が、入力していない工程の分か、見積書の中で行が分かれていない分かを先に確かめてください。見積書の側で合わないなら、どの行に当たるかを聞く点になります。比率は総額に対して計算しています。"
          : "値引きの行が別にあるか、転記の誤りが考えられます。見積書の側で合わないなら、値引きや調整の行を分けて書いてもらう点になります。",
        null, null, null));
    }

    // 1. 一式の割合
    if (p.lump != null) {
      var lr = p.lump / total;
      if (lr >= BENCH.lump.warn) {
        cards.push(card("warn", "内訳の無い「一式」が総額の " + pct(lr) + " あります",
          (lr >= BENCH.lump.strong ? "総額のかなりの部分が、中身の分からない金額です。" : "中身の分からない金額が、無視できない割合あります。") +
          "「一式」の中に何が入っているかが分からないと、後で「それは含まれていません」と言われたときに確かめようがありません。",
          "一式となっている " + man(p.lump) + " について、作業の項目と、それぞれの工数(人日)を分けて出していただけますか。データ移行が含まれる場合は、件数と回数の前提も教えてください。",
          BENCH.lump.src, NOTE.note6));
      } else {
        cards.push(card("ok", "「一式」は総額の " + pct(lr) + " です", "内訳の無い金額は小さめです。", null, BENCH.lump.src, null));
      }
    }

    // 2. 工程の比率
    if (!filled.length) {
      cards.push(card("na", "工程ごとの比率は出せません",
        "工程ごとの金額が入っていません。見積書に工程ごとの内訳が無い場合は、それ自体が確かめる点になります(下の聞き方を使えます)。",
        "工程ごと(要件定義・設計・プログラム作成・テスト・移行・管理)の金額と工数を、分けて出していただけますか。",
        null, NOTE.note6));
    } else if (onlyLump) {
      cards.push(card("na", "工程ごとの比率は出せません",
        "入力が「一式」だけなので、工程ごとの比率は出せません。管理やテストの費用も一式に含まれていると考えられます。", null, null, null));
    } else {
      var asks = {
        req: function (r) { return "要件定義の費用は総額の " + pct(r) + " です。要件定義では何回の打ち合わせと、どんな成果物(業務の流れの図・画面の一覧など)を想定していますか。決めきれなかった要件は、どの時点でいくらの追加になりますか。"; },
        test: function (r) { return "テストの費用は総額の " + pct(r) + " です。どの範囲のテスト(結合テスト・総合テスト・こちらが行う受入テストの支援)が含まれていますか。受入テストの準備は、見積もりのどこに入っていますか。"; },
        pm: function (r) { return (r === 0 ? "プロジェクト管理の費用が0円になっています。" : "プロジェクト管理の費用は総額の " + pct(r) + " です。") + "進み具合の報告や課題の管理は、どの項目に含まれていますか。定例会の頻度と出席者を教えてください。"; }
      };
      var links = { req: NOTE.req, test: NOTE.req, pm: null };
      ["req", "test", "pm"].forEach(function (k) {
        var b = BENCH.phase[k], v = p[k];
        if (v == null) {
          cards.push(card("na", b.label + "の金額が入っていません",
            "比率は出せません。見積書にこの行が無く、他の行や一式に含まれているとも書かれていなければ、確かめる点になります。",
            null, b.src, null));
          return;
        }
        var r = v / total;
        if (r < b.lo) {
          cards.push(card("warn", b.label + "が総額の " + pct(r) + " です",
            "目安(" + b.ref + ")と比べて小さめです(" + pct(b.lo) + " 未満で表示しています)。小さいこと自体は問題ではありませんが、その分の作業がどこで行われるのか(発注側の負担になっていないか)を確かめておくと安全です。",
            asks[k](r), b.src, links[k]));
        } else {
          cards.push(card("ok", b.label + "は総額の " + pct(r) + " です", "目安(" + b.ref + ")と比べて、極端に小さくはありません。", null, b.src, null));
        }
      });
    }

    // 3. 人月単価
    if (mm === 0) {
      cards.push(card("na", "工数が0人月になっています", "0人月では1人月あたりの金額を出せないため、判定に使っていません。見積書に工数が書かれていなければ、空欄にしてください。", null, null, null));
    } else if (mm != null) {
      var rate = total / mm;
      if (rate < BENCH.rate.lo || rate > BENCH.rate.hi) {
        cards.push(card("warn", "1人月あたり " + man(rate) + " です(目安 " + BENCH.rate.lo + "〜" + BENCH.rate.hi + "万円)",
          "総額を人月数で割った金額が、目安の幅から外れています。" + (rate > BENCH.rate.hi
            ? "人の作業(人月)以外の費用(ライセンス・機器・外部への委託など)が総額に含まれている可能性があります。"
            : "人月の数え方(管理や待ちの時間を含めているか)が、他社と違う可能性があります。"),
          rate > BENCH.rate.hi
            ? "総額のうち、人の作業(人月)以外の費用はいくらですか。ライセンスや機器の費用が含まれていれば、分けて書いていただけますか。"
            : mm + "人月の内訳を、役割(管理・設計・プログラム作成・テスト)ごとに教えていただけますか。",
          BENCH.rate.src, NOTE.note16));
      } else {
        cards.push(card("ok", "1人月あたり " + man(rate) + " です", "目安(" + BENCH.rate.lo + "〜" + BENCH.rate.hi + "万円)から外れていません。人月数そのものが妥当かは、作る範囲と比べて確かめてください。",
          null, BENCH.rate.src, NOTE.note16));
      }
    }

    // 4. 保守の年額
    if (maint != null) {
      var mr = maint / total;
      if (mr < BENCH.maint.lo || mr > BENCH.maint.hi) {
        cards.push(card("warn", "保守の年額が開発費の " + pct(mr) + " です",
          (mr > 1 ? "年額が開発費を上回っています。円のまま入れた場合や、月額と年額の取り違えでなければ、保守に含まれる費用の内訳を確かめる点です。" : "") +
          "業界記事の多くは年10〜20%です(" + pct(BENCH.maint.lo) + "〜" + pct(BENCH.maint.hi) + " の外で表示しています)。" + (mr < BENCH.maint.lo
            ? "小さめなので、障害対応・問い合わせ・小さな改修のどこまでが含まれているかで、後から別料金になる範囲が変わります。"
            : "大きめなので、サーバーの費用・ライセンス・改修の作業枠などが含まれている可能性があります。"),
          "保守の年額 " + man(maint) + " に含まれる作業(障害に対応する時間帯・問い合わせの件数・改修の作業枠)と、含まれない作業を一覧にしていただけますか。",
          BENCH.maint.src, NOTE.note16));
      } else {
        cards.push(card("ok", "保守の年額は開発費の " + pct(mr) + " です",
          "判定の線(年" + pct(BENCH.maint.lo) + "〜" + pct(BENCH.maint.hi) + ")の中です。" + (mr < 0.10
            ? "ただし業界記事の多く(年10〜20%)よりは小さめなので、含まれる作業の一覧をもらっておくと安全です。"
            : "含まれる作業の一覧はもらっておくと安全です。"),
          null, BENCH.maint.src, null));
      }
    }

    // 5. 段階によるぶれ幅(参考。確かめる点の件数には数えない)
    var s = BENCH.stage[input.stage] || BENCH.stage.proposal;
    cards.push(card("info", "「" + s.label + "」の見積もりは、" + man(total * s.lo) + "〜" + man(total * s.hi) + " の幅で動きえます",
      "見積もりは、要件が固まるほど幅が狭くなります。この段階の金額で予算を確定させると、後で足りなくなることがあります。",
      "この見積もりは、どの前提(画面の数・データの件数・連携先など)で出していますか。前提が変わったときに金額がどう動くかも、あわせて教えてください。",
      s.src, NOTE.rfp));

    var warnCount = cards.filter(function (c) { return c.kind === "warn"; }).length;
    var comparedCount = cards.filter(function (c) { return c.kind === "warn" || c.kind === "ok"; }).length;
    var asksAll = cards.filter(function (c) { return c.ask && c.kind !== "ok"; }).map(function (c) { return c.ask; });
    return { cards: cards, warnCount: warnCount, comparedCount: comparedCount, filledCount: filled.length, asks: asksAll };
  }

  // まとめて送るための文
  function composeAsks(asks) {
    if (!asks.length) return "";
    return "お見積もりをありがとうございます。社内で確認するにあたり、次の点を教えていただけますか。\n\n" +
      asks.map(function (a, i) { return (i + 1) + ". " + a; }).join("\n") +
      "\n\nお手数ですが、次回の打ち合わせまでにご回答いただけると助かります。";
  }

  var api = { BENCH: BENCH, SOURCES: SOURCES, NOTE: NOTE, PART_KEYS: PART_KEYS, parseNum: parseNum, pct: pct, man: man, evaluate: evaluate, composeAsks: composeAsks };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Estimate = api;
})(this);
