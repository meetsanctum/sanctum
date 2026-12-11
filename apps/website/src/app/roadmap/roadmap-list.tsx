"use client";

import { useState } from "react";

import {
  type Item,
  type Product,
  type Show,
  type Status,
  groupsFor,
  isShow,
  productCount,
  shows,
  statusCounts,
  statusNames,
} from "../../roadmap/roadmap";

const showNames: Record<Show, string> = { all: "All", ...statusNames };
const allProducts = "All products";

// The list and its two filters: which status, and which part of the
// product. On a computer the statuses are a row of segments and the products
// a row of chips, which wraps as products are added; on a phone, where they
// don't fit across, each is a pop-up menu.
export function RoadmapList(props: {
  items: Item[];
  products: Product[];
  show: Show;
  product: string | null;
}) {
  const { items, products } = props;
  const [show, setShow] = useState(props.show);
  const [product, setProduct] = useState(props.product);
  // Groups opened or folded by hand, by id; the rest as they start.
  const [opened, setOpened] = useState<Record<string, boolean>>({});

  // The address keeps both filters, in place of the one it had.
  function choose(nextShow: Show, nextProduct: string | null) {
    setShow(nextShow);
    setProduct(nextProduct);
    const url = new URL(window.location.href);
    url.searchParams.delete("status");
    url.searchParams.delete("product");
    if (nextShow !== "all") url.searchParams.set("status", nextShow);
    if (nextProduct) url.searchParams.set("product", nextProduct);
    window.history.replaceState(null, "", url);
  }

  const counts = statusCounts(items, product);
  const groups = groupsFor(items, show, product);
  const productChoices = [
    { value: "", name: allProducts },
    ...products.map((p) => ({ value: p.name, name: p.name, color: p.color })),
  ].map((choice) => ({
    ...choice,
    count: productCount(items, show, choice.value || null),
  }));
  const shownLabel = product
    ? `${showNames[show]}, ${product}`
    : showNames[show];

  return (
    <>
      <div className="roadmap-filters">
        <Segments
          legend="Show"
          name="status"
          value={show}
          choices={shows.map((id) => ({
            value: id,
            name: showNames[id],
            count: counts[id],
          }))}
          onChoose={(value) => choose(isShow(value) ? value : "all", product)}
        />
        <Segments
          legend="Product"
          name="product"
          look="chips"
          value={product ?? ""}
          choices={productChoices}
          onChoose={(value) => choose(show, value || null)}
        />
      </div>

      <section className="roadmap-list" aria-label={shownLabel}>
        {groups.length === 0 ? (
          <p className="roadmap-empty">
            {product ? `Nothing done for ${product} yet.` : "Nothing done yet."}
          </p>
        ) : (
          <div className="roadmap-card">
            {groups.map((group) => {
              const open = opened[group.id] ?? group.open;
              const listId = `roadmap-${group.id}`;
              return (
                <div key={group.id}>
                  <h2 className="group-head">
                    <button
                      type="button"
                      aria-expanded={open}
                      aria-controls={listId}
                      onClick={() =>
                        setOpened({ ...opened, [group.id]: !open })
                      }
                    >
                      <Chevron open={open} />
                      <Mark status={group.status} />
                      <span>{group.name}</span>
                      <span className="tally">{group.items.length}</span>
                    </button>
                  </h2>
                  <div id={listId} hidden={!open}>
                    {group.items.length === 0 ? (
                      <p className="group-empty">{group.empty}</p>
                    ) : (
                      <ul>
                        {group.items.map((item) => (
                          <Row key={item.id} item={item} />
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {show === "all" && (
          <p className="roadmap-more">
            What's already done is under{" "}
            <button type="button" onClick={() => choose("done", product)}>
              Done
            </button>
            .
          </p>
        )}
      </section>
    </>
  );
}

// One filter: radio buttons drawn as segments in one fill, or as chips each
// in its own with the colour the rows show, and the same choices as a pop-up
// menu for a phone. CSS shows one of the two. Chips wrap onto another line
// without breaking a fill, so the products take them.
function Segments(props: {
  legend: string;
  name: string;
  look?: "segments" | "chips";
  value: string;
  choices: { value: string; name: string; count: number; color?: string }[];
  onChoose: (value: string) => void;
}) {
  const chips = props.look === "chips";
  return (
    <>
      <fieldset className={chips ? "chips" : "segments"}>
        <legend className="visually-hidden">{props.legend}</legend>
        {props.choices.map((choice) => (
          <label className={chips ? "chip" : "segment"} key={choice.value}>
            <input
              type="radio"
              name={props.name}
              value={choice.value}
              checked={choice.value === props.value}
              onChange={() => props.onChoose(choice.value)}
            />
            {choice.color && (
              <span
                className="dot"
                style={{ background: choice.color }}
                aria-hidden="true"
              />
            )}
            <span>{choice.name}</span>
            <span className="tally">{choice.count}</span>
          </label>
        ))}
      </fieldset>
      <label className="menu">
        <span className="visually-hidden">{props.legend}</span>
        <select
          value={props.value}
          onChange={(event) => props.onChoose(event.target.value)}
        >
          {props.choices.map((choice) => (
            <option key={choice.value} value={choice.value}>
              {choice.name} ({choice.count})
            </option>
          ))}
        </select>
        <Chevron open />
      </label>
    </>
  );
}

function Row({ item }: { item: Item }) {
  return (
    <li className="item">
      <Mark status={item.status} />
      <span className="title">{item.title}</span>
      {item.products.length > 0 && (
        <span className="products">
          {item.products.map((p) => (
            <span className="product" key={p.name}>
              <span
                className="dot"
                style={{ background: p.color }}
                aria-hidden="true"
              />
              {p.name}
            </span>
          ))}
        </span>
      )}
    </li>
  );
}

// A status's mark, told apart by its shape and coloured as in Linear: a
// dashed ring for the backlog, a ring for in planning, a half-filled ring
// for in progress, a ring filled three quarters round for in review and a
// disc with a check for done.
function Mark({ status }: { status: Status }) {
  return (
    <span className={`mark ${status}`} aria-hidden="true">
      {status === "done" && (
        <svg viewBox="0 0 24 24">
          <path d="m5 12.5 4.5 4.5L19 7.5" />
        </svg>
      )}
    </span>
  );
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg className="chevron" viewBox="0 0 24 24" aria-hidden="true">
      <path d={open ? "m6 9 6 6 6-6" : "m9 6 6 6-6 6"} />
    </svg>
  );
}
