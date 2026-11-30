package com.sportbooking.data.remote

import com.sportbooking.data.remote.dto.AuthDto
import com.sportbooking.data.remote.dto.BookingPageDto
import com.sportbooking.data.remote.dto.BookingQuoteDto
import com.sportbooking.data.remote.dto.BookingReceiptDto
import com.sportbooking.data.remote.dto.BookingRequest
import com.sportbooking.data.remote.dto.CheckoutOptionsDto
import com.sportbooking.data.remote.dto.FacilityEnvelope
import com.sportbooking.data.remote.dto.ForgotPasswordRequest
import com.sportbooking.data.remote.dto.HomeDto
import com.sportbooking.data.remote.dto.LoginRequest
import com.sportbooking.data.remote.dto.MessageDto
import com.sportbooking.data.remote.dto.ProfileDto
import com.sportbooking.data.remote.dto.RegisterRequest
import com.sportbooking.data.remote.dto.ResendOtpRequest
import com.sportbooking.data.remote.dto.ResetPasswordRequest
import com.sportbooking.data.remote.dto.ReviewEnvelope
import com.sportbooking.data.remote.dto.ReviewListDto
import com.sportbooking.data.remote.dto.SlotScheduleDto
import com.sportbooking.data.remote.dto.UpdateProfileRequest
import com.sportbooking.data.remote.dto.UpsertReviewRequest
import com.sportbooking.data.remote.dto.UserEnvelope
import com.sportbooking.data.remote.dto.VerifyOtpRequest
import okhttp3.MultipartBody
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.Multipart
import retrofit2.http.POST
import retrofit2.http.PUT
import retrofit2.http.Part
import retrofit2.http.Path
import retrofit2.http.Query

interface SportApi {
    @POST("auth/register")
    suspend fun register(@Body body: RegisterRequest): MessageDto

    @POST("auth/register/verify")
    suspend fun registerVerify(@Body body: VerifyOtpRequest): AuthDto

    @POST("auth/otp/resend")
    suspend fun resendOtp(@Body body: ResendOtpRequest): MessageDto

    @POST("auth/password/forgot")
    suspend fun forgotPassword(@Body body: ForgotPasswordRequest): MessageDto

    @POST("auth/password/verify-otp")
    suspend fun verifyResetOtp(@Body body: VerifyOtpRequest): MessageDto

    @POST("auth/password/reset")
    suspend fun resetPassword(@Body body: ResetPasswordRequest): MessageDto

    @POST("auth/login")
    suspend fun login(@Body body: LoginRequest): AuthDto

    @GET("auth/me")
    suspend fun me(): UserEnvelope

    @GET("home")
    suspend fun home(@Query("sport") sport: String, @Query("q") query: String): HomeDto

    @GET("facilities/{id}")
    suspend fun facility(@Path("id") id: String): FacilityEnvelope

    @GET("facilities/{id}/slots")
    suspend fun slots(
        @Path("id") id: String,
        @Query("courtId") courtId: String,
        @Query("date") date: String,
    ): SlotScheduleDto

    @GET("checkout/options")
    suspend fun checkoutOptions(
        @Query("facilityId") facilityId: String,
        @Query("courtId") courtId: String? = null,
    ): CheckoutOptionsDto

    @POST("bookings/quote")
    suspend fun quote(@Body body: BookingRequest): BookingQuoteDto

    @POST("bookings")
    suspend fun createBooking(@Body body: BookingRequest): BookingReceiptDto

    @POST("bookings/{code}/pay")
    suspend fun retryPayment(@Path("code") code: String): BookingReceiptDto

    @GET("bookings")
    suspend fun bookings(@Query("filter") filter: String): BookingPageDto

    @POST("bookings/{code}/cancel")
    suspend fun cancel(@Path("code") code: String): BookingReceiptDto

    @GET("profile")
    suspend fun profile(): ProfileDto

    @PUT("profile")
    suspend fun updateProfile(@Body body: UpdateProfileRequest): UserEnvelope

    @Multipart
    @POST("profile/avatar")
    suspend fun uploadAvatar(@Part avatar: MultipartBody.Part): UserEnvelope

    @GET("reviews/mine")
    suspend fun myReviews(): ReviewListDto

    @POST("reviews")
    suspend fun createReview(@Body body: UpsertReviewRequest): ReviewEnvelope

    @PUT("reviews/{id}")
    suspend fun updateReview(@Path("id") id: String, @Body body: UpsertReviewRequest): ReviewEnvelope
}