# Tennis Academy Calendar System

A comprehensive calendar management system for the C2 Tennis Academy, built with HTML, CSS, JavaScript, and FullCalendar.js.

## 🎯 Features

### 📅 Calendar UI
- **FullCalendar Integration**: Month and week views with smooth navigation
- **Color-Coded Events**: Each class type has a distinct color
  - 🔴 High Performance = Red
  - 🟢 Private Lessons = Green  
  - 🔵 Adult Clinics = Blue
  - 🟡 Red Ball = Orange
- **Responsive Design**: Mobile and tablet friendly
- **Interactive Events**: Click events to view details
- **Date Selection**: Click dates to create new classes

### ➕ Add New Class Functionality
- **Floating Action Button (FAB)**: Easy access to create new classes
- **Comprehensive Form**: 
  - Class type dropdown
  - Date and time selectors
  - Coach assignment (loaded from database)
  - Student names input
  - Optional notes
- **Real-time Updates**: New classes appear immediately in calendar

### 🧠 Database Integration
- **Classes Table**: `id, type, date, start_time, end_time, coach_id, students, notes`
- **Coaches Table**: `id, name, email, phone`
- **RESTful API**: Full CRUD operations

### 🔗 API Endpoints
- `GET /api/classes` - Retrieve all classes
- `POST /api/classes` - Create new class
- `PUT /api/classes/:id` - Update existing class
- `DELETE /api/classes/:id` - Delete class
- `GET /api/coaches` - Get all coaches for dropdowns

## 🎨 UI Enhancements

### Color Scheme
```css
High Performance: #dc2626 (Red)
Private Lessons: #16a34a (Green)
Adult Clinics: #2563eb (Blue)
Red Ball: #ea580c (Orange)
```

### Interactive Features
- **Hover Effects**: Events scale and show tooltips
- **Modal Animations**: Smooth slide-in effects
- **Loading States**: Visual feedback during API calls
- **Notifications**: Success/error messages
- **Accessibility**: Keyboard navigation and focus indicators

### Responsive Design
- **Mobile**: Optimized layout for small screens
- **Tablet**: Adaptive toolbar and modal sizing
- **Desktop**: Full feature set with enhanced hover effects

## 🚀 Getting Started

### Prerequisites
- Modern web browser
- Backend API server (Node.js/Express recommended)
- PostgreSQL database

### Installation
1. Clone the repository
2. Ensure backend API endpoints are available
3. Open `calendar.html` in a web browser
4. For development, serve files through a local server

### File Structure
```
calendar.html          # Main calendar page
calendar.css           # Calendar-specific styles
global.css            # Global styles (imported)
CALENDAR_README.md    # This documentation
```

## 🔧 Configuration

### API Endpoints
Update the fetch URLs in the JavaScript if your API endpoints differ:

```javascript
// Example API calls
const response = await fetch('/api/classes');
const response = await fetch('/api/coaches');
```

### Database Schema
Ensure your database tables match the expected schema:

```sql
-- Classes table
CREATE TABLE classes (
  id SERIAL PRIMARY KEY,
  type VARCHAR(50) NOT NULL,
  date DATE NOT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  coach_id INTEGER REFERENCES coaches(id),
  students TEXT,
  notes TEXT
);

-- Coaches table
CREATE TABLE coaches (
  id SERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(100),
  phone VARCHAR(20)
);
```

## 🎯 Usage

### Viewing Classes
1. Open `calendar.html`
2. Navigate through months using arrow buttons
3. Click on any event to view details
4. Use week view for detailed time-based layout

### Creating Classes
1. Click the floating "+" button
2. Fill out the class form:
   - Select class type
   - Choose date and times
   - Assign a coach
   - Add student names (optional)
   - Include notes (optional)
3. Click "Save Class"

### Editing Classes
1. Click on an existing event
2. Click "Edit" in the details modal
3. Modify the form fields
4. Click "Save Class"

### Deleting Classes
1. Click on an event
2. Click "Delete" in the details modal
3. Confirm deletion

## 🎨 Customization

### Styling
- Modify `calendar.css` for visual changes
- Update color variables for different themes
- Adjust responsive breakpoints as needed

### Functionality
- Add new class types in the dropdown
- Modify API endpoints in JavaScript
- Extend event properties for additional data

### Localization
- Update date/time formats
- Translate UI text
- Adjust calendar locale settings

## 🔍 Troubleshooting

### Common Issues
1. **Events not loading**: Check API endpoints and network connectivity
2. **Coaches not appearing**: Verify coaches API is working
3. **Styling issues**: Ensure CSS files are properly linked
4. **Mobile responsiveness**: Test on various screen sizes

### Debug Mode
Enable console logging for debugging:
```javascript
// Add to JavaScript for detailed logging
console.log('Calendar events:', events);
console.log('API response:', response);
```

## 📱 Browser Support
- Chrome 80+
- Firefox 75+
- Safari 13+
- Edge 80+

## 🔒 Security Considerations
- Validate all form inputs
- Sanitize data before database insertion
- Implement proper authentication for admin functions
- Use HTTPS in production

## 📈 Performance
- Lazy loading for large datasets
- Optimized CSS animations
- Efficient event rendering
- Minimal DOM manipulation

## 🤝 Contributing
1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Test thoroughly
5. Submit a pull request

## 📄 License
This project is part of the C2 Tennis Academy system.

---

**Built with ❤️ for the C2 Tennis Academy** 