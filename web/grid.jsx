// The page's lists of records as grids (MI-27): mantine-datatable, in the page's look, sorted
// here in the page, with the lesser columns left out on a phone. Its styles are a layer of its
// own (main.jsx); it adds no <style>, which the Content-Security-Policy would refuse.
import { ActionIcon, Box, Checkbox, Group, Select, Text, UnstyledButton } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconSortAscending, IconSortDescending } from '@tabler/icons-react';
import { DataTable } from 'mantine-datatable';
import { Fragment, useState } from 'react';

// Wider than a phone (App.jsx's phone is max-width 48em): where a column marked `wide` shows.
export const WIDE = '(min-width: 48em)';
const PHONE = '(max-width: 48em)';

const order = (value, direction) => (a, b) => {
  const x = value(a);
  const y = value(b);
  // What has no value goes last, whichever way the column is sorted.
  if (x == null || x === '') return y == null || y === '' ? 0 : 1;
  if (y == null || y === '') return -1;
  const by = typeof x === 'string' && typeof y === 'string' ? x.localeCompare(y, undefined, { numeric: true, sensitivity: 'base' }) : x < y ? -1 : x > y ? 1 : 0;
  return direction === 'desc' ? -by : by;
};

/**
 * A grid of `records`. A column takes mantine-datatable's own fields, and also `wide` (shown
 * wider than a phone only) and `sortBy` (what it sorts by, of a record: its accessor's value
 * unless set). `sort` is how it is sorted at first, `{ columnAccessor, direction }`: as given
 * when left out. With `onOpen`, a click on a row, or Enter on its first cell, opens it.
 *
 * Its header and its foot stay in sight as the page scrolls (MI-105): the header under the page's bar,
 * the foot at the window's bottom, while the grid passes under them (`app.css`, `.kb-grid`). For that
 * the grid has no scroll of its own: mantine-datatable's scroll area would hold them inside it. A grid
 * wider than its room wraps its cells instead; on a phone its `wide` columns are left out. Its foot
 * says, on the right, how many records it shows, and of how many when `total` (the records before a
 * filter) is more.
 */
export function Grid({ records, columns, sort = null, onOpen = null, idAccessor = 'id', className = '', total = null, ...props }) {
  const [sortStatus, setSortStatus] = useState(sort);
  const phone = useMediaQuery(PHONE);
  const column = sortStatus && columns.find((c) => c.accessor === sortStatus.columnAccessor);
  const shown = column ? [...records].sort(order(column.sortBy ?? ((r) => r[column.accessor]), sortStatus.direction)) : records;
  const own = columns.map(({ wide, sortBy, phone: _phone, ...c }, i) => ({
    ...c,
    sortable: c.sortable ?? true,
    ...(wide ? { visibleMediaQuery: WIDE } : {}),
    // A row that opens can be reached by its first cell, a button: its click goes to the row.
    ...(onOpen && i === 0
      ? {
          render: (r, n) => <UnstyledButton className="kb-grid-open">{c.render ? c.render(r, n) : r[c.accessor]}</UnstyledButton>,
        }
      : {}),
  }));
  const count = records.length;
  const of = total != null && total > count ? `${count} of ${total} records` : `${count} ${count === 1 ? 'record' : 'records'}`;
  if (phone) {
    return (
      <GridCards
        records={shown}
        columns={columns}
        sortStatus={sortStatus}
        onSort={setSortStatus}
        onOpen={onOpen}
        idAccessor={idAccessor}
        className={className}
        of={of}
        {...props}
      />
    );
  }
  return (
    <Box className="kb-grid-box">
      <DataTable
        className={`kb-grid ${className}`}
        withTableBorder
        borderRadius="md"
        striped
        highlightOnHover
        verticalSpacing={6}
        fz="sm"
        records={shown}
        columns={own}
        idAccessor={idAccessor}
        sortStatus={sortStatus ?? undefined}
        onSortStatusChange={setSortStatus}
        onRowClick={onOpen ? ({ record }) => onOpen(record) : undefined}
        rowClassName={onOpen ? 'kb-grid-opens' : undefined}
        // Its own "No records" is always there, only faded out: each list says itself when it is empty.
        emptyState={<span />}
        {...props}
      />
      <Text size="sm" className="kb-grid-foot" aria-live="polite">
        {of}
      </Text>
    </Box>
  );
}

/** A value a cell shows as plain text, which a card then names by its column's title. */
const plain = (v) => typeof v === 'string' || typeof v === 'number';
const empty = (v) => v == null || v === '' || v === false || (Array.isArray(v) && !v.length);

/**
 * A grid on a phone (MI-138): each record a card, its title on the whole width and its other cells
 * in a line below, a plain value named by its column's title. The title is the column marked
 * `phone: 'title'`, or the first; a column marked `phone: 'hide'` is left out, as a `wide` one is.
 * It keeps the grid's sorting (a select of the sortable columns and a way), its picking
 * (`selectedRecords`), a row's details (`rowExpansion`, by their ids) and its row's attributes.
 */
function GridCards({ records, columns, sortStatus, onSort, onOpen, idAccessor, className, of, ...props }) {
  const shown = columns.filter((c) => !c.wide && c.phone !== 'hide');
  const titleColumn = shown.find((c) => c.phone === 'title') ?? shown[0];
  const rest = shown.filter((c) => c !== titleColumn);
  const cell = (c, r, i) => (c.render ? c.render(r, i) : r[c.accessor]);
  const sortable = columns.filter((c) => (c.sortable ?? true) && typeof c.title === 'string');
  const id = (r) => (typeof idAccessor === 'function' ? idAccessor(r) : r[idAccessor]);
  const selected = props.selectedRecords ? new Set(props.selectedRecords.map(id)) : null;
  const expanded = props.rowExpansion?.expanded?.recordIds ? new Set(props.rowExpansion.expanded.recordIds) : null;
  const rowClass = typeof props.rowClassName === 'function' ? props.rowClassName : () => props.rowClassName ?? '';
  return (
    <Box className="kb-grid-box kb-grid-cards-box">
      {sortable.length > 1 && (
        <Group gap="xs" wrap="nowrap" className="kb-grid-sort">
          <Select
            size="xs"
            aria-label="Sort by"
            placeholder="Sort by"
            data={sortable.map((c) => ({ value: String(c.accessor), label: c.title }))}
            value={sortStatus ? String(sortStatus.columnAccessor) : null}
            onChange={(v) => onSort(v ? { columnAccessor: v, direction: sortStatus?.direction ?? 'asc' } : null)}
            clearable
            className="kb-grow"
          />
          <ActionIcon
            variant="default"
            size="input-xs"
            aria-label={sortStatus?.direction === 'desc' ? 'Descending' : 'Ascending'}
            disabled={!sortStatus}
            onClick={() => onSort({ ...sortStatus, direction: sortStatus.direction === 'desc' ? 'asc' : 'desc' })}
          >
            {sortStatus?.direction === 'desc' ? <IconSortDescending size={16} /> : <IconSortAscending size={16} />}
          </ActionIcon>
        </Group>
      )}
      <Box className={`kb-grid-cards ${className}`} role="list">
        {records.map((r, i) => {
          const key = id(r);
          const pickable = selected && (props.isRecordSelectable ? props.isRecordSelectable(r, i) : true);
          const details = rest
            .map((c) => [c, cell(c, r, i)])
            .filter(([, v]) => !empty(v));
          return (
            <Fragment key={key}>
              <Box
                role="listitem"
                className={`kb-grid-card ${onOpen ? 'kb-grid-opens' : ''} ${rowClass(r, i)}`}
                {...(props.customRowAttributes ? props.customRowAttributes(r, i) : {})}
                onClick={onOpen ? () => onOpen(r) : undefined}
              >
                <Group gap="xs" wrap="nowrap" align="flex-start">
                  {pickable && (
                    <Checkbox
                      size="xs"
                      mt={3}
                      checked={selected.has(key)}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => {
                        const on = e.currentTarget.checked;
                        const next = on ? [...props.selectedRecords, r] : props.selectedRecords.filter((x) => id(x) !== key);
                        props.onSelectedRecordsChange(next);
                      }}
                      {...(props.getRecordSelectionCheckboxProps ? props.getRecordSelectionCheckboxProps(r, i) : {})}
                    />
                  )}
                  <Box className="kb-grid-card-title">
                    {onOpen ? <UnstyledButton className="kb-grid-open">{cell(titleColumn, r, i)}</UnstyledButton> : cell(titleColumn, r, i)}
                  </Box>
                </Group>
                {details.length > 0 && (
                  <Box className="kb-grid-card-details">
                    {details.map(([c, v]) => (
                      <span key={String(c.accessor)} className="kb-grid-card-cell">
                        {plain(v) && typeof c.title === 'string' && c.title ? <span className="kb-grid-card-label">{c.title} </span> : null}
                        {v}
                      </span>
                    ))}
                  </Box>
                )}
              </Box>
              {expanded?.has(key) && props.rowExpansion.content && <Box className="kb-grid-card-expansion">{props.rowExpansion.content({ record: r, index: i })}</Box>}
            </Fragment>
          );
        })}
      </Box>
      <Text size="sm" className="kb-grid-foot" aria-live="polite">
        {of}
      </Text>
    </Box>
  );
}
