package com.sportbooking.user.ui.cart

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.ShoppingCart
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.sportbooking.user.R
import com.sportbooking.user.ui.components.EmptyState
import com.sportbooking.user.ui.components.PrimaryButton
import com.sportbooking.user.ui.components.SecondaryButton
import com.sportbooking.user.ui.theme.spacing

@Composable
fun CartScreen(
    onReselect: (facilityId: String, courtId: String) -> Unit,
    onCheckout: (facilityId: String, courtId: String, date: String, time: String, hours: Int) -> Unit,
    modifier: Modifier = Modifier,
    viewModel: CartViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    LaunchedEffect(Unit) { viewModel.refreshAvailability() }

    CartContent(
        state = state,
        onRefresh = viewModel::refreshAvailability,
        onRemove = viewModel::remove,
        onReselect = onReselect,
        onCheckout = onCheckout,
        modifier = modifier,
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun CartContent(
    state: CartUiState,
    onRefresh: () -> Unit,
    onRemove: (String) -> Unit,
    onReselect: (facilityId: String, courtId: String) -> Unit,
    onCheckout: (facilityId: String, courtId: String, date: String, time: String, hours: Int) -> Unit,
    modifier: Modifier = Modifier,
) {
    Scaffold(
        topBar = {
            TopAppBar(
                title = {
                    Text(
                        text = stringResource(R.string.cart_title),
                        fontWeight = FontWeight.Bold,
                    )
                },
            )
        },
        modifier = modifier,
    ) { padding ->
        if (state.items.isEmpty()) {
            EmptyState(
                title = stringResource(R.string.cart_empty),
                message = stringResource(R.string.cart_add),
                icon = Icons.Rounded.ShoppingCart,
                modifier = Modifier
                    .fillMaxSize()
                    .padding(padding),
            )
        } else {
            LazyColumn(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(padding),
                contentPadding = PaddingValues(MaterialTheme.spacing.normal),
                verticalArrangement = Arrangement.spacedBy(MaterialTheme.spacing.normal),
            ) {
                items(state.items, key = { it.item.id }) { row ->
                    CartItemCard(
                        row = row,
                        onRemove = { onRemove(row.item.id) },
                        onReselect = { onReselect(row.item.facilityId, row.item.courtId) },
                        onCheckout = {
                            onCheckout(
                                row.item.facilityId,
                                row.item.courtId,
                                row.item.date,
                                row.item.time,
                                row.item.hours,
                            )
                        },
                    )
                }
            }
        }
    }
}

@Composable
private fun CartItemCard(
    row: CartRow,
    onRemove: () -> Unit,
    onReselect: () -> Unit,
    onCheckout: () -> Unit,
) {
    val booked = row.available == false
    Card(
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(
            modifier = Modifier.padding(MaterialTheme.spacing.normal),
            verticalArrangement = Arrangement.spacedBy(MaterialTheme.spacing.small),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.Top,
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(row.item.facilityName, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                    Text(row.item.courtName, style = MaterialTheme.typography.bodyMedium)
                    Text(
                        "${row.item.date} · ${row.item.time} (${row.item.hours}h)",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                IconButton(onClick = onRemove) {
                    Icon(Icons.Rounded.Delete, contentDescription = stringResource(R.string.cart_remove))
                }
            }

            if (booked) {
                Text(
                    text = stringResource(R.string.cart_booked),
                    color = MaterialTheme.colorScheme.error,
                    style = MaterialTheme.typography.bodyMedium,
                    fontWeight = FontWeight.SemiBold,
                )
                PrimaryButton(
                    text = stringResource(R.string.cart_reselect),
                    onClick = onReselect,
                    modifier = Modifier.fillMaxWidth(),
                )
            } else {
                Text(
                    text = stringResource(R.string.cart_available),
                    color = MaterialTheme.colorScheme.primary,
                    style = MaterialTheme.typography.bodySmall,
                )
                Row(horizontalArrangement = Arrangement.spacedBy(MaterialTheme.spacing.small)) {
                    SecondaryButton(
                        text = stringResource(R.string.cart_reselect),
                        onClick = onReselect,
                        modifier = Modifier.weight(1f),
                    )
                    PrimaryButton(
                        text = stringResource(R.string.booking_continue_cta),
                        onClick = onCheckout,
                        modifier = Modifier.weight(1f),
                    )
                }
            }
        }
    }
}
