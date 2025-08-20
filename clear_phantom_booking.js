// Clear Phantom Booked Classes - Console Commands
// Run these commands in your browser's developer console while on the parent portal page

console.log('🔧 Clearing phantom booked classes...');

// Check current localStorage data
console.log('Current manualBookedClasses:', localStorage.getItem('manualBookedClasses'));
console.log('Current bookedClassesFilter:', localStorage.getItem('bookedClassesFilter'));

// Clear the phantom booking data
localStorage.removeItem('manualBookedClasses');
localStorage.removeItem('bookedClassesFilter');

console.log('✅ Phantom booking data cleared!');

// Verify the data is gone
console.log('After clearing - manualBookedClasses:', localStorage.getItem('manualBookedClasses'));
console.log('After clearing - bookedClassesFilter:', localStorage.getItem('bookedClassesFilter'));

// Refresh the page to see the changes
console.log('🔄 Refreshing page...');
// Uncomment the next line if you want to automatically refresh the page
// location.reload();

console.log('📋 Next steps:');
console.log('1. The phantom booking should now be gone');
console.log('2. If you still see it, try a hard refresh (Ctrl+F5 or Cmd+Shift+R)');
console.log('3. If the problem persists, check the database for any orphaned records');
