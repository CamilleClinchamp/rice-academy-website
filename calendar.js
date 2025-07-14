const e = React.createElement;

function Calendar() {
  const [selectedDays, setSelectedDays] = React.useState([]);
  const [currentDate, setCurrentDate] = React.useState(new Date());

  const daysInMonth = new Date(
    currentDate.getFullYear(),
    currentDate.getMonth() + 1,
    0
  ).getDate();

  const firstDayOfMonth = new Date(
    currentDate.getFullYear(),
    currentDate.getMonth(),
    1
  );

  const daysOfWeek = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  const startDay = firstDayOfMonth.getDay();

  const handleDayClick = (day) => {
    const date = new Date(
      currentDate.getFullYear(),
      currentDate.getMonth(),
      day
    );
    const dateString = date.toISOString().split("T")[0];

    if (selectedDays.includes(dateString)) {
      setSelectedDays(selectedDays.filter((d) => d !== dateString));
    } else {
      setSelectedDays([...selectedDays, dateString]);
    }
  };

  const goToPreviousMonth = () => {
    setCurrentDate(
      new Date(currentDate.getFullYear(), currentDate.getMonth() - 1, 1)
    );
  };

  const goToNextMonth = () => {
    setCurrentDate(
      new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 1)
    );
  };

  const isToday = (day) => {
    const today = new Date();
    return (
      day === today.getDate() &&
      currentDate.getMonth() === today.getMonth() &&
      currentDate.getFullYear() === today.getFullYear()
    );
  };

  // Reset selection when month changes
  React.useEffect(() => {
    setSelectedDays([]);
  }, [currentDate]);

  window.getSelectedCalendarDays = () => {
    return selectedDays;
  };

  return (
    e(React.Fragment, null,
      e("div", { className: "max-w-md mx-auto bg-white rounded-xl shadow-lg overflow-hidden transition-all duration-300 hover:shadow-xl" },
        e("div", { className: "p-6" },
          e("div", { className: "flex items-center justify-between mb-4" },
            e("button", { onClick: goToPreviousMonth, className: "p-2 rounded-full text-gray-600 hover:bg-gray-100 focus:outline-none focus:ring-2 focus:ring-blue-500 transition-colors", "aria-label": "Previous month" },
              e("svg", { xmlns: "http://www.w3.org/2000/svg", className: "h-5 w-5", viewBox: "0 0 20 20", fill: "currentColor" },
                e("path", { fillRule: "evenodd", d: "M12.707 5.293a1 1 0 010 1.414L9.414 10l3.293 3.293a1 1 0 01-1.414 1.414l-4-4a1 1 0 010-1.414l4-4a1 1 0 011.414 0z", clipRule: "evenodd" })
              )
            ),
            e("h2", { className: "text-xl font-bold text-gray-800" },
              currentDate.toLocaleString("default", {
                month: "long",
                year: "numeric",
              })
            ),
            e("button", { onClick: goToNextMonth, className: "p-2 rounded-full text-gray-600 hover:bg-gray-100 focus:outline-none focus:ring-2 focus:ring-blue-500 transition-colors", "aria-label": "Next month" },
              e("svg", { xmlns: "http://www.w3.org/2000/svg", className: "h-5 w-5", viewBox: "0 0 20 20", fill: "currentColor" },
                e("path", { fillRule: "evenodd", d: "M7.293 14.707a1 1 0 010-1.414L10.586 10 7.293 6.707a1 1 0 011.414-1.414l4 4a1 1 0 010 1.414l-4 4a1 1 0 01-1.414 0z", clipRule: "evenodd" })
              )
            )
          ),
          e("div", { className: "grid grid-cols-7 gap-1 mb-2" },
            daysOfWeek.map((day) =>
              e("div", { key: day, className: "text-center py-2 text-sm font-medium text-gray-500" }, day)
            )
          ),
          e("div", { className: "grid grid-cols-7 gap-1" },
            Array.from({ length: startDay }).map((_, index) =>
              e("div", { key: `empty-${index}`, className: "py-2" })
            ),
            Array.from({ length: daysInMonth }).map((_, i) => {
              const day = i + 1;
              const date = new Date(
                currentDate.getFullYear(),
                currentDate.getMonth(),
                day
              );
              const dateString = date.toISOString().split("T")[0];
              const isSelected = selectedDays.includes(dateString);
              const isCurrentDay = isToday(day);

              return e("button", {
                key: day,
                type: "button",
                onClick: () => handleDayClick(day),
                className: `
                  aspect-square flex items-center justify-center py-2 text-sm
                  rounded-md transition-all duration-200
                  ${
                    isSelected
                      ? "bg-blue-500 text-white font-semibold shadow-inner"
                      : isCurrentDay
                      ? "bg-blue-100 text-blue-600 font-medium ring-2 ring-blue-300"
                      : "text-gray-700 hover:bg-blue-50"
                  }
                  focus:outline-none focus:ring-2 focus:ring-blue-300
                `,
              }, day);
            })
          )
        ),
        e("div", { className: "border-t border-gray-200 px-6 py-4 bg-gray-50" },
          e("h3", { className: "text-sm font-medium text-gray-700 mb-2" },
            `Selected Dates (${selectedDays.length}):`
          ),
          e("div", { className: "flex flex-wrap gap-2" },
            selectedDays.length > 0
              ? selectedDays.map((date) =>
                  e("span", {
                    key: date,
                    className: "inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-blue-100 text-blue-800",
                  }, new Date(date).toLocaleDateString())
                )
              : e("p", { className: "text-sm text-gray-500 italic" }, "No dates selected")
          )
        )
      )
    )
  );
}

const domContainer = document.querySelector('#calendar-root');
const root = ReactDOM.createRoot(domContainer);
root.render(e(Calendar));
