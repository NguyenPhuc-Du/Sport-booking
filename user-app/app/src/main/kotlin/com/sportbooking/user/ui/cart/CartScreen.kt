package com.sportbooking.user.ui.cart

import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CalendarMonth
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.ErrorOutline
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.ShoppingCart
import androidx.compose.material.icons.rounded.SportsScore
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.sportbooking.data.local.CartCourtItem
import com.sportbooking.user.R
import com.sportbooking.user.ui.components.EmptyState
import com.sportbooking.user.ui.components.PrimaryButton
import com.sportbooking.user.ui.theme.PillShape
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
    LaunchedEffect(viewModel) {
        viewModel.navigateCheckout.collect { first ->
            onCheckout(first.facilityId, first.courtId, first.date, first.time, first.hours)
        }
    }

    CartContent(
        state = state,
        onRemove = viewModel::remove,
        onReselect = onReselect,
        onCheckoutOne = { item ->
            onCheckout(item.facilityId, item.courtId, item.date, item.time, item.hours)
        },
        onOpenMerge = viewModel::openMergeSheet,
        onDismissMerge = viewModel::dismissMergeSheet,
        onToggleMerge = viewModel::toggleMergeItem,
        onConfirmMerge = viewModel::confirmMergeCheckout,
        onSelectAll = viewModel::selectAllAvailable,
        modifier = modifier,
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun CartContent(
    state: CartUiState,
    onRemove: (String) -> Unit,
    onReselect: (facilityId: String, courtId: String) -> Unit,
    onCheckoutOne: (CartCourtItem) -> Unit,
    onOpenMerge: () -> Unit,
    onDismissMerge: () -> Unit,
    onToggleMerge: (String) -> Unit,
    onConfirmMerge: () -> Unit,
    onSelectAll: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val availableCount = state.items.count { it.available != false }

    Scaffold(
        topBar = {
            TopAppBar(
                title = {
                    Column {
                        Text(
                            text = stringResource(R.string.cart_title),
                            fontWeight = FontWeight.Bold,
                        )
                        if (state.items.isNotEmpty()) {
                            Text(
                                text = stringResource(R.string.cart_count, state.items.size),
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(
                    containerColor = MaterialTheme.colorScheme.background,
                ),
            )
        },
        bottomBar = {
            if (state.items.isNotEmpty()) {
                Surface(
                    tonalElevation = 6.dp,
                    shadowElevation = 8.dp,
                    color = MaterialTheme.colorScheme.surface,
                ) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .navigationBarsPadding()
                            .padding(
                                horizontal = MaterialTheme.spacing.normal,
                                vertical = MaterialTheme.spacing.medium,
                            ),
                        verticalArrangement = Arrangement.spacedBy(MaterialTheme.spacing.small),
                    ) {
                        Text(
                            text = if (availableCount > 0) {
                                stringResource(R.string.cart_merge_subtitle)
                            } else {
                                stringResource(R.string.cart_booked)
                            },
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        PrimaryButton(
                            text = stringResource(R.string.cart_pay_n, availableCount.coerceAtLeast(1)),
                            onClick = onOpenMerge,
                            enabled = availableCount > 0,
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
                }
            }
        },
        containerColor = MaterialTheme.colorScheme.background,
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
                contentPadding = PaddingValues(
                    start = MaterialTheme.spacing.normal,
                    end = MaterialTheme.spacing.normal,
                    top = MaterialTheme.spacing.small,
                    bottom = MaterialTheme.spacing.extraLarge,
                ),
                verticalArrangement = Arrangement.spacedBy(MaterialTheme.spacing.medium),
            ) {
                items(state.items, key = { it.item.id }) { row ->
                    CartItemCard(
                        row = row,
                        onRemove = { onRemove(row.item.id) },
                        onReselect = { onReselect(row.item.facilityId, row.item.courtId) },
                        onCheckoutOne = { onCheckoutOne(row.item) },
                    )
                }
            }
        }
    }

    if (state.mergeSheetOpen) {
        ModalBottomSheet(
            onDismissRequest = onDismissMerge,
            sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
            containerColor = MaterialTheme.colorScheme.surface,
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = MaterialTheme.spacing.normal)
                    .padding(bottom = MaterialTheme.spacing.extraLarge),
                verticalArrangement = Arrangement.spacedBy(MaterialTheme.spacing.medium),
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(
                        text = stringResource(R.string.cart_merge_title),
                        style = MaterialTheme.typography.titleLarge,
                        fontWeight = FontWeight.Bold,
                    )
                    Text(
                        text = stringResource(R.string.cart_merge_subtitle),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }

                TextButton(
                    onClick = onSelectAll,
                    modifier = Modifier.align(Alignment.End),
                ) {
                    Text(stringResource(R.string.cart_select_all))
                }

                state.items.forEach { row ->
                    MergeSelectRow(
                        row = row,
                        selected = row.item.id in state.selectedIds,
                        onToggle = { onToggleMerge(row.item.id) },
                    )
                }

                if (state.mergeError == "NEED_ONE") {
                    Text(
                        text = stringResource(R.string.cart_merge_need_one),
                        color = MaterialTheme.colorScheme.error,
                        style = MaterialTheme.typography.bodySmall,
                    )
                }

                PrimaryButton(
                    text = stringResource(
                        R.string.cart_merge_confirm,
                        state.selectedIds.size,
                    ),
                    onClick = onConfirmMerge,
                    enabled = state.selectedIds.isNotEmpty(),
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }
    }
}

@Composable
private fun CartItemCard(
    row: CartRow,
    onRemove: () -> Unit,
    onReselect: () -> Unit,
    onCheckoutOne: () -> Unit,
) {
    val booked = row.available == false
    val borderColor = if (booked) {
        MaterialTheme.colorScheme.error.copy(alpha = 0.45f)
    } else {
        MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.55f)
    }

    Card(
        shape = MaterialTheme.shapes.large,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        border = BorderStroke(1.dp, borderColor),
        elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(
            modifier = Modifier.padding(MaterialTheme.spacing.normal),
            verticalArrangement = Arrangement.spacedBy(MaterialTheme.spacing.medium),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.Top,
            ) {
                Column(
                    modifier = Modifier.weight(1f),
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    Text(
                        text = row.item.facilityName,
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.Bold,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                    MetaLine(
                        icon = Icons.Rounded.SportsScore,
                        text = row.item.courtName,
                    )
                }
                IconButton(
                    onClick = onRemove,
                    modifier = Modifier.size(40.dp),
                ) {
                    Icon(
                        imageVector = Icons.Rounded.DeleteOutline,
                        contentDescription = stringResource(R.string.cart_remove),
                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }

            Row(
                horizontalArrangement = Arrangement.spacedBy(MaterialTheme.spacing.small),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                InfoChip(
                    icon = Icons.Rounded.CalendarMonth,
                    text = row.item.date,
                )
                InfoChip(
                    icon = Icons.Rounded.Schedule,
                    text = "${row.item.time} · ${stringResource(R.string.cart_hours, row.item.hours)}",
                )
            }

            AvailabilityBadge(available = !booked)

            HorizontalDivider(
                color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.45f),
            )

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                TextButton(onClick = onReselect) {
                    Text(
                        text = stringResource(R.string.cart_reselect),
                        fontWeight = FontWeight.SemiBold,
                    )
                }
                if (!booked) {
                    TextButton(onClick = onCheckoutOne) {
                        Text(
                            text = stringResource(R.string.cart_checkout_one),
                            fontWeight = FontWeight.SemiBold,
                            color = MaterialTheme.colorScheme.primary,
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun MergeSelectRow(
    row: CartRow,
    selected: Boolean,
    onToggle: () -> Unit,
) {
    val enabled = row.available != false
    val border by animateColorAsState(
        targetValue = when {
            !enabled -> MaterialTheme.colorScheme.error.copy(alpha = 0.35f)
            selected -> MaterialTheme.colorScheme.primary.copy(alpha = 0.55f)
            else -> MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.5f)
        },
        label = "mergeBorder",
    )
    val bg by animateColorAsState(
        targetValue = when {
            !enabled -> MaterialTheme.colorScheme.errorContainer.copy(alpha = 0.25f)
            selected -> MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.35f)
            else -> MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.35f)
        },
        label = "mergeBg",
    )

    Surface(
        shape = MaterialTheme.shapes.medium,
        color = bg,
        border = BorderStroke(1.dp, border),
        modifier = Modifier
            .fillMaxWidth()
            .clip(MaterialTheme.shapes.medium)
            .clickable(enabled = enabled, onClick = onToggle),
    ) {
        Row(
            modifier = Modifier.padding(
                horizontal = MaterialTheme.spacing.small,
                vertical = MaterialTheme.spacing.medium,
            ),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Checkbox(
                checked = selected && enabled,
                onCheckedChange = { onToggle() },
                enabled = enabled,
            )
            Spacer(Modifier.width(4.dp))
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                Text(
                    text = row.item.facilityName,
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    text = row.item.courtName,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    text = "${row.item.date} · ${row.item.time} · ${stringResource(R.string.cart_hours, row.item.hours)}",
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                if (!enabled) {
                    Text(
                        text = stringResource(R.string.cart_booked),
                        color = MaterialTheme.colorScheme.error,
                        style = MaterialTheme.typography.labelMedium,
                        fontWeight = FontWeight.SemiBold,
                    )
                }
            }
        }
    }
}

@Composable
private fun AvailabilityBadge(available: Boolean) {
    val bg = if (available) {
        MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.55f)
    } else {
        MaterialTheme.colorScheme.errorContainer.copy(alpha = 0.55f)
    }
    val fg = if (available) {
        MaterialTheme.colorScheme.onPrimaryContainer
    } else {
        MaterialTheme.colorScheme.onErrorContainer
    }
    val icon = if (available) Icons.Rounded.CheckCircle else Icons.Rounded.ErrorOutline
    val label = if (available) {
        stringResource(R.string.cart_available)
    } else {
        stringResource(R.string.cart_booked)
    }

    Row(
        modifier = Modifier
            .clip(PillShape)
            .background(bg)
            .padding(horizontal = 10.dp, vertical = 5.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Icon(
            imageVector = icon,
            contentDescription = null,
            tint = fg,
            modifier = Modifier.size(14.dp),
        )
        Text(
            text = label,
            style = MaterialTheme.typography.labelMedium,
            fontWeight = FontWeight.SemiBold,
            color = fg,
        )
    }
}

@Composable
private fun InfoChip(
    icon: ImageVector,
    text: String,
) {
    Row(
        modifier = Modifier
            .clip(PillShape)
            .background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.55f))
            .padding(horizontal = 10.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Icon(
            imageVector = icon,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.primary,
            modifier = Modifier.size(14.dp),
        )
        Text(
            text = text,
            style = MaterialTheme.typography.labelMedium,
            fontWeight = FontWeight.Medium,
            color = MaterialTheme.colorScheme.onSurface,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
private fun MetaLine(
    icon: ImageVector,
    text: String,
) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Icon(
            imageVector = icon,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.primary,
            modifier = Modifier.size(16.dp),
        )
        Text(
            text = text,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
        )
    }
}
