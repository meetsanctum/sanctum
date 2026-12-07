"use client";

import { Button } from "@meetsanctum/ui-sdk/button";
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
} from "../../roadmap/roadmap";

import { en as roadmapWords } from "../../roadmap/words.en";
import { en as words } from "./words.en";

const showNames: Record<Show, string> = {
  all: words.all,
  ...roadmapWords.statusNames,
};

// The list and its two filters: which status, and which part of the
// product. On a computer each is a row of segments; on a phone, where they
// don't fit across, a pop-up menu.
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
    { value: "", name: words.allProducts },
    ...products.map((p) => ({ value: p.name, name: p.name })),
  ].map((choice) => ({
    ...choice,
    count: productCount(items, show, choice.value || null),
  }));
  const shownLabel = words.shownLabel(showNames[show], product);

  return (
    <>
      <div className="roadmap-filters">
        <Segments
          legend={words.show}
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
          legend={words.product}
          name="product"
          value={product ?? ""}
          choices={productChoices}
          onChoose={(value) => choose(show, value || null)}
        />
      </div>

      <section className="roadmap-list" aria-label={shownLabel}>
        {groups.length === 0 ? (
          <p className="roadmap-empty">{words.nothingDone(product)}</p>
        ) : (
          <div className="roadmap-card">
            {groups.map((group) => {
              const open = opened[group.id] ?? group.open;
              const listId = `roadmap-${group.id}`;
              return (
                <div key={group.id}>
                  <h2 className="group-head">
                    <Button
                      variant="website-group"
                      size="website-group"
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
                    </Button>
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
            {words.alreadyDone}{" "}
            <Button
              variant="website-link"
              size="website-inline"
              type="button"
              onClick={() => choose("done", product)}
            >
              {roadmapWords.statusNames.done}
            </Button>
            .
          </p>
        )}
      </section>
    </>
  );
}

// One filter: radio buttons drawn as segments, and the same choices as a
// pop-up menu for a phone. CSS shows one of the two.
function Segments(props: {
  legend: string;
  name: string;
  value: string;
  choices: { value: string; name: string; count: number }[];
  onChoose: (value: string) => void;
}) {
  return (
    <>
      <fieldset className="segments">
        <legend className="visually-hidden">{props.legend}</legend>
        {props.choices.map((choice) => (
          <label key={choice.value}>
            <input
              type="radio"
              name={props.name}
              value={choice.value}
              checked={choice.value === props.value}
              onChange={() => props.onChoose(choice.value)}
            />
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

// A status's mark, told apart by its shape: a dashed ring for the backlog, a
// ring for in planning, a half-filled ring for in progress and a green disc
// with a check for done.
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
