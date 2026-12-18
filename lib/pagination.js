/**
 * Pagination helper — sama persis dengan versi Express lama,
 * tapi menerima { page, per_page } langsung (bukan req object).
 */
function pagination({ page = 1, per_page = 10 }, data) {
  const totalData = data.length
  const perPage = Number(per_page) || 10
  let currentPage = Number(page) || 1
  const pageCount = totalData > 0 ? Math.ceil(totalData / perPage) : 1
  if (currentPage > pageCount) currentPage = pageCount

  const displayedData = data.slice((currentPage - 1) * perPage, currentPage * perPage)
  const nextPage = currentPage < pageCount ? currentPage + 1 : null
  const prevPage = currentPage > 1 ? currentPage - 1 : null

  const lastData = currentPage * perPage
  const firstData = lastData - perPage + 1
  const to = lastData > totalData ? totalData : lastData
  const from = firstData < 1 ? (totalData > 0 ? 1 : 0) : firstData

  const displayPrevPage = currentPage - 2
  let firstVisible = Math.max(displayPrevPage, 1)
  const displayNextPage = firstVisible + 4
  const lastVisible = Math.min(displayNextPage, pageCount)
  firstVisible = Math.max(lastVisible - 4, 1)

  const links = []
  links.push({ label: '&laquo; First', page: currentPage === 1 ? null : 1, active: currentPage !== 1 })
  links.push({ label: '&lsaquo; Prev', page: prevPage, active: prevPage !== null })
  for (let i = firstVisible; i <= lastVisible; i++) {
    links.push({ label: `${i}`, page: i, active: i === currentPage })
  }
  links.push({ label: 'Next &rsaquo;', page: nextPage, active: nextPage !== null })
  links.push({ label: 'Last &raquo;', page: currentPage === pageCount ? null : pageCount, active: currentPage !== pageCount })

  return {
    data: displayedData,
    pagination: {
      from,
      to,
      total: totalData,
      page: currentPage,
      last_page: pageCount,
      items_per_page: perPage,
      links,
      next_page: nextPage,
      prev_page: prevPage,
    },
  }
}

module.exports = { pagination }
