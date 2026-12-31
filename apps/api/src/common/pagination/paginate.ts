// Expects one item more than pageSize to have been fetched.
export const paginate = <T>(
  items: T[],
  pageSize: number,
  cursorKey: (item: T) => string,
) => {
  const page = items.slice(0, pageSize);
  const lastItem = page[page.length - 1];
  return {
    items: page,
    pagination: {
      pageSize,
      nextCursor:
        items.length > pageSize && lastItem !== undefined
          ? cursorKey(lastItem)
          : null,
    },
  };
};
