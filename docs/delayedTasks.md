- All Admin functionalities:
  retreive all resources
  deleting all resources
  etc..

- Some security tasks regarding Authintication:
  APIFeatures.filter() must not allow query parameters to override security restrictions like GET /api/v1/businesses?owner=ANOTHER_OWNER_ID

- Fix bugs:
  Suit Customer response for thier needs only.(The API does not expose internal fields that shouldn't be returned).
  Query parameters cannot override ownership restrictions.
  Query parameters cannot expose inactive services to customers.

- Bookings:
  Validate the requested timestamp format.
  concurrency-safe solution for overlap query in Booking Creation.
  remove owner logic from handlerFactory getOne (owner can't get other owners' resources).
  put vacations in business working hours
  Add a business Rule: owner can create Bookings for customers
  Add a business Rule: vacation time exceptions
  Add a business Rule: Autocomplete Booking after its time passes without cancelation.

- WaitLists:
  test redis and BullMQ funtionalities.
  update deactivation cancelation process.
  Git and Deploy course section
  unit/integration/end-to-end testing

- Future inhancements:
  Testing APIFeatures in all resources.
  put ownerCheck in general method
  Add a business Rule: how long a pending booking holds a slot before the owner responds.
  Add a business Rule: Cancelation Restrictions.
  Add a business Rule: Business owners to have a separate endpoint to cancel an individual booking.
  Add a business Rule: Owner A creates multiple services for Business A.
  Add a business Rule: Add other timezones rather than UTC.
