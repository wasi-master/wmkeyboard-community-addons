from datetime import datetime
from decimal import Decimal, ROUND_HALF_UP
from wm import plugin, ui, storage, share

# Persistent state backed by storage permission
state = plugin.state(
    persist=True,
    key="quickbill_v2_state",
    tab=0,
    product="",
    quantity="1",
    price="",
    edit_index=-1,
    customer="",
    phone="",
    bill_date="",
    shop_name="",
    template="tailoring",
    lang="en",
    style="compact",
    currency="₹",
    discount_type="none",
    discount_val="",
    gst_rate="0",
    show_words=True,
    items=[],
    catalog=[],
    history=[],
    cat_name="",
    cat_price="",
    cat_search=""
)

TWO_PLACES = Decimal("0.01")

STRINGS = {
    "en": {
        "bill": "BILL",
        "estimate": "ESTIMATE",
        "invoice": "TAX INVOICE",
        "customer": "Customer",
        "phone": "Phone",
        "date": "Date",
        "subtotal": "Subtotal",
        "discount": "Discount",
        "gst": "GST",
        "total": "TOTAL",
        "total_eq": "Total",
        "words": "In Words",
        "only": "Only",
        "rupees": "Rupees",
        "paise": "Paise",
        "and": "and",
        "zero": "Zero",
        "thanks": "Thank you!",
        "no_items": "Add at least one item to generate a bill."
    },
    "hi": {
        "bill": "बिल",
        "estimate": "अनुमानित बिल",
        "invoice": "जीएसटी बिल",
        "customer": "ग्राहक",
        "phone": "फ़ोन",
        "date": "दिनांक",
        "subtotal": "उप-कुल",
        "discount": "छूट",
        "gst": "जीएसटी",
        "total": "कुल योग",
        "total_eq": "कुल",
        "words": "शब्दों में",
        "only": "मात्र",
        "rupees": "रुपये",
        "paise": "पैसे",
        "and": "और",
        "zero": "शून्य",
        "thanks": "धन्यवाद!",
        "no_items": "बिल बनाने के लिए कम से कम एक आइटम जोड़ें।"
    }
}

ONES_EN = [
    "", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine",
    "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen",
    "Seventeen", "Eighteen", "Nineteen"
]
TENS_EN = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"]

HINDI_0_99 = [
    "शून्य", "एक", "दो", "तीन", "चार", "पाँच", "छह", "सात", "आठ", "नौ",
    "दस", "ग्यारह", "बारह", "तेरह", "चौदह", "पंद्रह", "सोलह", "सत्रह", "अठारह", "उन्नीस",
    "बीस", "इक्कीस", "बाईस", "तेईस", "चौबीस", "पच्चीस", "छब्बीस", "सत्ताईस", "अट्ठाईस", "उनतीस",
    "तीस", "इकतीस", "बत्तीस", "तैंतीस", "चौंतीस", "पैंतीस", "छत्तीस", "सैंतीस", "अड़तीस", "उनतालीस",
    "चालीस", "इकतालीस", "बयालीस", "तैंतालीस", "चवालीस", "पैंतालीस", "छियालीस", "सैंतालीस", "अड़तालीस", "उनचास",
    "पचास", "इक्यावन", "बावन", "तिरपन", "चौवन", "पचपन", "छप्पन", "सत्तावन", "अट्ठावन", "उनसठ",
    "साठ", "इकसठ", "बासठ", "तिरसठ", "चौंसठ", "पैंसठ", "छियासठ", "सड़सठ", "अड़सठ", "उनहत्तर",
    "सत्तर", "इकहत्तर", "बहत्तर", "तिहत्तर", "चौहत्तर", "पचहत्तर", "छिहत्तर", "सतहत्तर", "अठहत्तर", "उनासी",
    "अस्सी", "इक्यासी", "बयासी", "तिरासी", "चौरासी", "पचासी", "छियासी", "सत्तासी", "अट्ठासी", "नवासी",
    "नब्बे", "इक्यानवे", "बानवे", "तिरानवे", "चौरानवे", "पचानवे", "छियानवे", "सत्तानवे", "अट्ठानवे", "निन्यानवे"
]

def t(key):
    lang = state.lang if state.lang in STRINGS else "en"
    return STRINGS[lang][key]

def money(value):
    val = Decimal(str(value)).quantize(TWO_PLACES, rounding=ROUND_HALF_UP)
    if val == val.to_integral():
        return str(int(val))
    return f"{val:.2f}".rstrip("0").rstrip(".") if "." in f"{val:.2f}" and len(f"{val:.2f}".split(".")[1].rstrip("0")) == 0 else f"{val:.2f}"

def qty_fmt(value):
    val = Decimal(str(value)).normalize()
    text = format(val, "f")
    if "." in text:
        text = text.rstrip("0").rstrip(".")
    return text or "0"

def parse_decimal(value, label, allow_zero=True):
    raw = str(value).strip()
    if raw == "":
        return Decimal("0") if allow_zero else None
    try:
        num = Decimal(raw)
        if not num.is_finite() or num < 0 or (not allow_zero and num <= 0):
            raise ValueError()
        return num
    except Exception:
        raise ValueError(f"Invalid {label}.")

def _two_digits_en(n):
    if n < 20:
        return ONES_EN[n]
    tens, ones = divmod(n, 10)
    return TENS_EN[tens] + (" " + ONES_EN[ones] if ones else "")

def _int_to_words_en(n):
    if n == 0:
        return "Zero"
    parts = []
    crore, n = divmod(n, 10000000)
    lakh, n = divmod(n, 100000)
    thousand, n = divmod(n, 1000)
    hundred, rem = divmod(n, 100)
    if crore:
        parts.append(_int_to_words_en(crore) + " Crore")
    if lakh:
        parts.append(_two_digits_en(lakh) + " Lakh")
    if thousand:
        parts.append(_two_digits_en(thousand) + " Thousand")
    if hundred:
        parts.append(ONES_EN[hundred] + " Hundred")
    if rem:
        parts.append(_two_digits_en(rem))
    return " ".join(parts)

def _int_to_words_hi(n):
    if n == 0:
        return HINDI_0_99[0]
    parts = []
    crore, n = divmod(n, 10000000)
    lakh, n = divmod(n, 100000)
    thousand, n = divmod(n, 1000)
    hundred, rem = divmod(n, 100)
    if crore:
        parts.append(_int_to_words_hi(crore) + " करोड़")
    if lakh:
        parts.append(HINDI_0_99[lakh] + " लाख")
    if thousand:
        parts.append(HINDI_0_99[thousand] + " हज़ार")
    if hundred:
        parts.append(HINDI_0_99[hundred] + " सौ")
    if rem:
        parts.append(HINDI_0_99[rem])
    return " ".join(parts)

def amount_in_words(amount, lang="en", currency="₹"):
    val = Decimal(str(amount)).quantize(TWO_PLACES, rounding=ROUND_HALF_UP)
    whole = int(val)
    frac = int(((val - Decimal(whole)) * 100).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
    if lang == "hi":
        major = "रुपये" if currency == "₹" else currency
        minor = "पैसे"
        main_words = f"{_int_to_words_hi(whole)} {major}"
        if frac > 0:
            main_words += f" और {_int_to_words_hi(frac)} {minor}"
        return f"{main_words} मात्र"
    major = "Rupees" if currency == "₹" else ("Dollars" if currency == "$" else ("Euros" if currency == "€" else ("Pounds" if currency == "£" else currency)))
    minor = "Paise" if currency == "₹" else "Cents"
    main_words = f"{_int_to_words_en(whole)} {major}"
    if frac > 0:
        main_words += f" and {_int_to_words_en(frac)} {minor}"
    return f"{main_words} Only"

def calculate_totals(items=None, discount_type=None, discount_val=None, gst_rate=None):
    items = state.items if items is None else items
    discount_type = state.discount_type if discount_type is None else discount_type
    discount_val = state.discount_val if discount_val is None else discount_val
    gst_rate = state.gst_rate if gst_rate is None else gst_rate

    subtotal = sum((Decimal(str(it["amount"])) for it in items), Decimal("0")).quantize(TWO_PLACES, rounding=ROUND_HALF_UP)

    disc_num = Decimal("0")
    try:
        raw_d = str(discount_val).strip()
        if raw_d:
            d = Decimal(raw_d)
            if d.is_finite() and d > 0:
                disc_num = d
    except Exception:
        disc_num = Decimal("0")

    if discount_type == "percent":
        pct = min(disc_num, Decimal("100"))
        discount_amt = (subtotal * pct / Decimal("100")).quantize(TWO_PLACES, rounding=ROUND_HALF_UP)
    elif discount_type == "flat":
        discount_amt = min(disc_num, subtotal).quantize(TWO_PLACES, rounding=ROUND_HALF_UP)
    else:
        discount_amt = Decimal("0.00")

    taxable = max(Decimal("0.00"), subtotal - discount_amt).quantize(TWO_PLACES, rounding=ROUND_HALF_UP)

    try:
        gst_pct = Decimal(str(gst_rate).strip() or "0")
        if not gst_pct.is_finite() or gst_pct < 0:
            gst_pct = Decimal("0")
    except Exception:
        gst_pct = Decimal("0")

    gst_amt = (taxable * gst_pct / Decimal("100")).quantize(TWO_PLACES, rounding=ROUND_HALF_UP)
    grand_total = (taxable + gst_amt).quantize(TWO_PLACES, rounding=ROUND_HALF_UP)

    return {
        "subtotal": subtotal,
        "discount_amt": discount_amt,
        "discount_pct": disc_num if discount_type == "percent" else Decimal("0"),
        "taxable": taxable,
        "gst_pct": gst_pct,
        "gst_amt": gst_amt,
        "total": grand_total
    }

def ensure_date():
    if not state.bill_date.strip():
        return datetime.now().strftime("%d-%b-%Y")
    return state.bill_date.strip()

def add_or_update_item():
    name = state.product.strip()
    if not name:
        ui.toast("Enter a product name.")
        return
    try:
        if str(state.quantity).strip() == "":
            ui.toast("Enter a quantity.")
            return
        qty = parse_decimal(state.quantity, "quantity", allow_zero=False)
        if str(state.price).strip() == "":
            ui.toast("Enter a unit price.")
            return
        price = parse_decimal(state.price, "unit price", allow_zero=True)
    except ValueError as exc:
        ui.toast(str(exc))
        return

    amount = (qty * price).quantize(TWO_PLACES, rounding=ROUND_HALF_UP)
    entry = {
        "name": name,
        "qty": qty_fmt(qty),
        "price": money(price),
        "amount": money(amount)
    }
    items = list(state.items)
    if 0 <= state.edit_index < len(items):
        items[state.edit_index] = entry
        state.items = items
        state.edit_index = -1
        ui.toast("Item updated.")
    else:
        items.append(entry)
        state.items = items
        ui.toast("Item added.")

    state.product = ""
    state.quantity = "1"
    state.price = ""

def start_edit_item(index):
    items = list(state.items)
    if 0 <= index < len(items):
        it = items[index]
        state.product = it["name"]
        state.quantity = str(it["qty"])
        state.price = str(it["price"])
        state.edit_index = index
        state.tab = 0
        ui.toast(f"Editing: {it['name']}")

def cancel_edit():
    state.edit_index = -1
    state.product = ""
    state.quantity = "1"
    state.price = ""

def remove_item(index):
    items = list(state.items)
    if 0 <= index < len(items):
        items.pop(index)
        state.items = items
        if state.edit_index == index:
            cancel_edit()
        elif state.edit_index > index:
            state.edit_index -= 1
        ui.toast("Item removed.")

def clear_bill():
    state.items = []
    state.customer = ""
    state.phone = ""
    state.bill_date = ""
    state.discount_type = "none"
    state.discount_val = ""
    state.gst_rate = "0"
    cancel_edit()
    ui.toast("Draft cleared.")

def add_catalog_item():
    name = state.cat_name.strip()
    if not name:
        ui.toast("Enter product name.")
        return
    try:
        if str(state.cat_price).strip() == "":
            ui.toast("Enter default price.")
            return
        price = parse_decimal(state.cat_price, "price", allow_zero=True)
    except ValueError as exc:
        ui.toast(str(exc))
        return

    cat = list(state.catalog)
    updated = False
    for i, c in enumerate(cat):
        if c["name"].lower() == name.lower():
            cat[i] = {"name": name, "price": money(price)}
            updated = True
            break
    if not updated:
        cat.append({"name": name, "price": money(price)})
    state.catalog = cat
    state.cat_name = ""
    state.cat_price = ""
    ui.toast("Saved to catalogue." if not updated else "Updated in catalogue.")

def quick_use_catalog(index, add_immediately=False):
    cat = list(state.catalog)
    if not (0 <= index < len(cat)):
        return
    entry = cat[index]
    if add_immediately:
        price = Decimal(str(entry["price"]))
        items = list(state.items)
        items.append({
            "name": entry["name"],
            "qty": "1",
            "price": money(price),
            "amount": money(price)
        })
        state.items = items
        ui.toast(f"Added {entry['name']} (1 × {state.currency}{money(price)})")
    else:
        state.product = entry["name"]
        state.quantity = "1"
        state.price = str(entry["price"])
        state.edit_index = -1
        state.tab = 0
        ui.toast(f"Loaded {entry['name']}")

def delete_catalog_item(index):
    cat = list(state.catalog)
    if 0 <= index < len(cat):
        cat.pop(index)
        state.catalog = cat
        ui.toast("Removed from catalogue.")

def save_to_history():
    if not state.items:
        ui.toast("Add items before saving bill.")
        return
    totals = calculate_totals()
    record = {
        "id": datetime.now().strftime("%Y%m%d%H%M%S"),
        "saved_at": datetime.now().strftime("%d-%b %I:%M %p"),
        "customer": state.customer.strip(),
        "phone": state.phone.strip(),
        "bill_date": ensure_date(),
        "shop_name": state.shop_name.strip(),
        "template": state.template,
        "lang": state.lang,
        "style": state.style,
        "currency": state.currency,
        "discount_type": state.discount_type,
        "discount_val": state.discount_val,
        "gst_rate": state.gst_rate,
        "show_words": state.show_words,
        "items": list(state.items),
        "total": money(totals["total"])
    }
    hist = list(state.history)
    hist.insert(0, record)
    state.history = hist[:30]
    ui.toast("Bill saved to history.")

def load_from_history(index):
    hist = list(state.history)
    if 0 <= index < len(hist):
        rec = hist[index]
        state.customer = rec.get("customer", "")
        state.phone = rec.get("phone", "")
        state.bill_date = rec.get("bill_date", "")
        state.shop_name = rec.get("shop_name", "")
        state.template = rec.get("template", "tailoring")
        state.lang = rec.get("lang", "en")
        state.style = rec.get("style", "compact")
        state.currency = rec.get("currency", "₹")
        state.discount_type = rec.get("discount_type", "none")
        state.discount_val = rec.get("discount_val", "")
        state.gst_rate = rec.get("gst_rate", "0")
        state.show_words = rec.get("show_words", True)
        state.items = list(rec.get("items", []))
        cancel_edit()
        state.tab = 0
        ui.toast("Bill loaded into editor.")

def delete_history(index):
    hist = list(state.history)
    if 0 <= index < len(hist):
        hist.pop(index)
        state.history = hist
        ui.toast("History entry deleted.")

def share_bill_text():
    text = build_bill()
    if not state.items:
        ui.toast(t("no_items"))
        return
    try:
        share.text(text, title="Customer Bill")
    except Exception as exc:
        ui.toast(f"Share unavailable: {exc}")

def build_bill():
    if not state.items:
        return t("no_items")

    c = state.currency
    totals = calculate_totals()
    header_title = t("invoice") if totals["gst_pct"] > 0 else (t("estimate") if state.template == "estimate" else t("bill"))
    shop = state.shop_name.strip()
    cust = state.customer.strip()
    phone = state.phone.strip()
    bdate = ensure_date()
    has_adjustments = totals["discount_amt"] > 0 or totals["gst_amt"] > 0
    words_line = f"{t('words')}: {amount_in_words(totals['total'], state.lang, c)}" if state.show_words else ""

    if state.style == "compact":
        lines = []
        if shop:
            lines.append(f"*{shop}*")
        if cust or phone or state.bill_date.strip():
            meta = []
            if cust:
                meta.append(f"{t('customer')}: {cust}")
            if phone:
                meta.append(f"{t('phone')}: {phone}")
            if state.bill_date.strip():
                meta.append(f"{t('date')}: {bdate}")
            lines.append(" | ".join(meta))
        if lines:
            lines.append("-" * 28)

        for it in state.items:
            qty = Decimal(str(it["qty"]))
            price = Decimal(str(it["price"]))
            amt = Decimal(str(it["amount"]))
            if qty == 1:
                lines.append(f"{it['name']} = {c}{money(amt)}")
            else:
                lines.append(f"{qty_fmt(qty)}*{money(price)} {it['name']} = {c}{money(amt)}")

        lines.append("")
        if has_adjustments:
            lines.append(f"{t('subtotal')} = {c}{money(totals['subtotal'])}")
            if totals["discount_amt"] > 0:
                d_lbl = f"{t('discount')} ({qty_fmt(totals['discount_pct'])}%)" if state.discount_type == "percent" else t("discount")
                lines.append(f"{d_lbl} = -{c}{money(totals['discount_amt'])}")
            if totals["gst_amt"] > 0:
                lines.append(f"{t('gst')} ({qty_fmt(totals['gst_pct'])}%) = +{c}{money(totals['gst_amt'])}")
        lines.append(f"{t('total_eq')} = {c}{money(totals['total'])}/-")
        if words_line:
            lines.append(words_line)
        return "\n".join(lines)

    if state.style == "receipt":
        sep = "-" * 34
        lines = []
        if shop:
            lines.append(shop.center(34))
        lines.append(header_title.center(34))
        lines.append(sep)
        if cust:
            lines.append(f"{t('customer')}: {cust}")
        if phone:
            lines.append(f"{t('phone')}: {phone}")
        lines.append(f"{t('date')}: {bdate}")
        lines.append(sep)
        for it in state.items:
            qty = Decimal(str(it["qty"]))
            price = Decimal(str(it["price"]))
            amt = Decimal(str(it["amount"]))
            lines.append(it["name"])
            lines.append(f"  {qty_fmt(qty)} x {c}{money(price)} = {c}{money(amt)}")
        lines.append(sep)
        if has_adjustments:
            lines.append(f"{t('subtotal')}: {c}{money(totals['subtotal'])}")
            if totals["discount_amt"] > 0:
                d_lbl = f"{t('discount')} ({qty_fmt(totals['discount_pct'])}%)" if state.discount_type == "percent" else t("discount")
                lines.append(f"{d_lbl}: -{c}{money(totals['discount_amt'])}")
            if totals["gst_amt"] > 0:
                lines.append(f"{t('gst')} ({qty_fmt(totals['gst_pct'])}%): +{c}{money(totals['gst_amt'])}")
        lines.append(f"{t('total')}: {c}{money(totals['total'])}/-")
        if words_line:
            lines.append(words_line)
        lines.append(sep)
        lines.append(t("thanks").center(34))
        return "\n".join(lines)

    # ASCII Box format
    width = 36
    border = "+" + "-" * (width + 2) + "+"
    def box_line(text, center=False):
        s = str(text)
        if len(s) > width:
            s = s[:width - 1] + "…"
        s = s.center(width) if center else s.ljust(width)
        return f"| {s} |"

    lines = [border]
    if shop:
        lines.append(box_line(shop, center=True))
    lines.append(box_line(header_title, center=True))
    lines.append(border)
    if cust:
        lines.append(box_line(f"{t('customer')}: {cust}"))
    if phone:
        lines.append(box_line(f"{t('phone')}: {phone}"))
    lines.append(box_line(f"{t('date')}: {bdate}"))
    lines.append(border)
    for it in state.items:
        qty = Decimal(str(it["qty"]))
        price = Decimal(str(it["price"]))
        amt = Decimal(str(it["amount"]))
        if qty == 1:
            detail = f"{it['name']} = {c}{money(amt)}"
        else:
            detail = f"{qty_fmt(qty)}*{money(price)} {it['name']} = {c}{money(amt)}"
        lines.append(box_line(detail))
    lines.append(border)
    if has_adjustments:
        lines.append(box_line(f"{t('subtotal')}: {c}{money(totals['subtotal'])}"))
        if totals["discount_amt"] > 0:
            d_lbl = f"{t('discount')} ({qty_fmt(totals['discount_pct'])}%)" if state.discount_type == "percent" else t("discount")
            lines.append(box_line(f"{d_lbl}: -{c}{money(totals['discount_amt'])}"))
        if totals["gst_amt"] > 0:
            lines.append(box_line(f"{t('gst')} ({qty_fmt(totals['gst_pct'])}%): +{c}{money(totals['gst_amt'])}"))
    lines.append(box_line(f"{t('total')}: {c}{money(totals['total'])}/-"))
    if words_line:
        # Wrap words cleanly inside ASCII box
        rem = words_line
        while rem:
            lines.append(box_line(rem[:width]))
            rem = rem[width:]
    lines.append(border)
    return "\n".join(lines)

def render_bill_tab():
    totals = calculate_totals()
    is_editing = 0 <= state.edit_index < len(state.items)

    # Quick-pick chips/buttons from saved catalogue
    quick_picks = []
    if state.catalog:
        pick_buttons = []
        for idx, cat_it in enumerate(state.catalog[:8]):
            pick_buttons.append(
                ui.button(
                    f"+ {cat_it['name']} ({state.currency}{cat_it['price']})",
                    on_click=lambda i=idx: quick_use_catalog(i, add_immediately=True)
                )
            )
        quick_picks.append(ui.section("Quick add from saved products", *pick_buttons))

    item_rows = []
    for idx, it in enumerate(state.items):
        qty = Decimal(str(it["qty"]))
        price = Decimal(str(it["price"]))
        amt = Decimal(str(it["amount"]))
        subtitle = f"{qty_fmt(qty)} × {state.currency}{money(price)} = {state.currency}{money(amt)}"
        item_rows.append(
            ui.item(
                title=it["name"],
                subtitle=subtitle,
                icon="edit" if idx == state.edit_index else "shopping_bag",
                trailing=f"{state.currency}{money(amt)}",
                actions={
                    "Edit": lambda i=idx: start_edit_item(i),
                    "Remove": lambda i=idx: remove_item(i)
                }
            )
        )

    form_buttons = [
        ui.button(
            "Update item" if is_editing else "Add item",
            on_click=add_or_update_item,
            primary=True,
            icon="check" if is_editing else "add"
        )
    ]
    if is_editing:
        form_buttons.append(ui.button("Cancel edit", on_click=cancel_edit, icon="close"))

    children = [
        *quick_picks,
        ui.section(
            "Edit product" if is_editing else "Add product",
            ui.input(
                label="Product name",
                value=state.product,
                on_change=lambda v: setattr(state, "product", v),
                placeholder="e.g. Designer lining blouse"
            ),
            ui.row(
                ui.input(
                    label="Quantity",
                    value=state.quantity,
                    on_change=lambda v: setattr(state, "quantity", v),
                    kind="number",
                    placeholder="1"
                ),
                ui.input(
                    label="Unit price",
                    value=state.price,
                    on_change=lambda v: setattr(state, "price", v),
                    kind="number",
                    placeholder="0"
                )
            ),
            ui.row(*form_buttons)
        ),
        ui.section(
            f"Items ({len(state.items)})",
            *(item_rows if item_rows else [ui.caption("No products added yet. Draft auto-saves.")])
        ),
        ui.section(
            "Discount & GST",
            ui.row(
                ui.select(
                    [("none", "No discount"), ("percent", "% Off"), ("flat", f"{state.currency} Flat")],
                    value=state.discount_type,
                    on_change=lambda v: setattr(state, "discount_type", v),
                    label="Discount"
                ),
                ui.input(
                    label="Discount value",
                    value=state.discount_val,
                    on_change=lambda v: setattr(state, "discount_val", v),
                    kind="number",
                    placeholder="0"
                )
            ),
            ui.select(
                [("0", "No GST (0%)"), ("5", "GST 5%"), ("12", "GST 12%"), ("18", "GST 18%"), ("28", "GST 28%")],
                value=state.gst_rate,
                on_change=lambda v: setattr(state, "gst_rate", v),
                label="GST rate"
            )
        ),
        ui.row(
            ui.stat("Subtotal", f"{state.currency}{money(totals['subtotal'])}"),
            ui.stat("Grand Total", f"{state.currency}{money(totals['total'])}")
        ),
        ui.section(
            "Customer & bill date (optional)",
            ui.input(
                label="Customer name",
                value=state.customer,
                on_change=lambda v: setattr(state, "customer", v),
                placeholder="Customer name"
            ),
            ui.row(
                ui.input(
                    label="Phone",
                    value=state.phone,
                    on_change=lambda v: setattr(state, "phone", v),
                    kind="phone",
                    placeholder="Mobile number"
                ),
                ui.input(
                    label="Bill date",
                    value=state.bill_date,
                    on_change=lambda v: setattr(state, "bill_date", v),
                    placeholder=datetime.now().strftime("%d-%b-%Y")
                )
            )
        ),
        ui.section(
            "Format & language",
            ui.select(
                [("compact", "Compact"), ("receipt", "Receipt"), ("ascii", "ASCII box")],
                value=state.style,
                on_change=lambda v: setattr(state, "style", v),
                style="segmented"
            ),
            ui.row(
                ui.select(
                    [("en", "English"), ("hi", "हिंदी (Hindi)")],
                    value=state.lang,
                    on_change=lambda v: setattr(state, "lang", v),
                    label="Language"
                ),
                ui.select(
                    [("₹", "₹ INR"), ("$", "$ USD"), ("€", "€ EUR"), ("£", "£ GBP")],
                    value=state.currency,
                    on_change=lambda v: setattr(state, "currency", v),
                    label="Currency"
                )
            )
        ),
        ui.section(
            "Preview · Insert or copy",
            ui.output(build_bill(), mono=True, insertable=True, copyable=True)
        ),
        ui.row(
            ui.button("Save bill", on_click=save_to_history, primary=True, icon="bookmark"),
            ui.button("Share", on_click=share_bill_text, icon="share"),
            ui.button("Clear", on_click=clear_bill, icon="delete")
        )
    ]
    return ui.column(*children, gap=10)

def render_products_tab():
    query = state.cat_search.strip().lower()
    rows = []
    for idx, item in enumerate(state.catalog):
        if query and query not in item["name"].lower():
            continue
        rows.append(
            ui.item(
                title=item["name"],
                subtitle=f"Saved rate: {state.currency}{item['price']}",
                icon="inventory_2",
                trailing=f"{state.currency}{item['price']}",
                actions={
                    "+1 to Bill": lambda i=idx: quick_use_catalog(i, add_immediately=True),
                    "Edit Qty": lambda i=idx: quick_use_catalog(i, add_immediately=False),
                    "Delete": lambda i=idx: delete_catalog_item(i)
                }
            )
        )

    return ui.column(
        ui.section(
            "Save frequent product",
            ui.input(
                label="Product name",
                value=state.cat_name,
                on_change=lambda v: setattr(state, "cat_name", v),
                placeholder="e.g. Blouse plain"
            ),
            ui.input(
                label="Default unit price",
                value=state.cat_price,
                on_change=lambda v: setattr(state, "cat_price", v),
                kind="number",
                placeholder="100"
            ),
            ui.button("Save product", on_click=add_catalog_item, primary=True, icon="add")
        ),
        ui.section(
            f"Saved catalogue ({len(state.catalog)})",
            ui.input(
                label="Search products",
                value=state.cat_search,
                on_change=lambda v: setattr(state, "cat_search", v),
                placeholder="Filter saved items..."
            ),
            *(rows if rows else [ui.caption("No saved products yet. Add frequently billed items above.")])
        ),
        gap=10
    )

def render_history_tab():
    rows = []
    for idx, rec in enumerate(state.history):
        who = rec.get("customer") or "Walk-in customer"
        count = len(rec.get("items", []))
        cur = rec.get("currency", "₹")
        rows.append(
            ui.item(
                title=f"{who} · {cur}{rec.get('total', '0')}",
                subtitle=f"{rec.get('bill_date', '')} · {count} item(s) · {rec.get('saved_at', '')}",
                icon="history",
                trailing=f"{cur}{rec.get('total', '0')}",
                actions={
                    "Reopen": lambda i=idx: load_from_history(i),
                    "Delete": lambda i=idx: delete_history(i)
                }
            )
        )

    return ui.column(
        ui.section(
            f"Saved bills ({len(state.history)})",
            *(rows if rows else [ui.caption("No saved bills yet. Tap 'Save bill' after generating a bill.")])
        ),
        gap=10
    )

def render_settings_tab():
    return ui.column(
        ui.section(
            "Shop & template",
            ui.input(
                label="Shop / Business name (optional)",
                value=state.shop_name,
                on_change=lambda v: setattr(state, "shop_name", v),
                placeholder="e.g. RG Tailors & Boutique"
            ),
            ui.select(
                [("tailoring", "Tailoring / Boutique"), ("retail", "Retail / General"), ("estimate", "Estimate / Quote")],
                value=state.template,
                on_change=lambda v: setattr(state, "template", v),
                label="Bill template"
            ),
            ui.select(
                [(True, "Include amount in words"), (False, "Hide amount in words")],
                value=state.show_words,
                on_change=lambda v: setattr(state, "show_words", bool(v)),
                label="Amount in words"
            )
        ),
        gap=10
    )

def render():
    return ui.column(
        ui.title("Quick Bill Pro"),
        ui.tabs(
            ui.page("Bill", render_bill_tab()),
            ui.page("Products", render_products_tab()),
            ui.page("History", render_history_tab()),
            ui.page("Setup", render_settings_tab()),
            on_change=lambda idx: setattr(state, "tab", idx)
        ),
        gap=8
    )

@plugin.command("Clear Draft", icon="delete")
def clear_command():
    clear_bill()

@plugin.command("Save Bill", icon="bookmark")
def save_command():
    save_to_history()
